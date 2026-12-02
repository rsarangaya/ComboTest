// Cars, boats and planes: arcade-honest physics and box models.
// Local axes: +z forward, +y up, +x to the vehicle's left.
import { M } from './world.js';
import { S, SH, Frame, part, qYPR, qMul, qAxis, qNorm, qRot, clamp, rr, damp, groundAt, water, wrapA, toast } from './common.js';
import { hit, hitPoint, carve, explode, smoke, fire, splash, particle, supportBelow } from './city.js';

const F = new Frame();
const _v = [0, 0, 0], _w = [0, 0, 0], _u = [0, 0, 0], _l = [0, 0, 0], _q = [0, 0, 0, 1];
const QY90 = [0, Math.SQRT1_2, 0, Math.SQRT1_2];

class Vehicle {
  constructor(kind, x, y, z, yaw) {
    this.kind = kind; this.x = x; this.y = y; this.z = z; this.yaw = yaw; this.pitch = 0; this.roll = 0;
    this.vx = 0; this.vy = 0; this.vz = 0; this.q = [0, 0, 0, 1]; this.hp = 100; this.wrecked = false; this.gone = false;
    this.driver = null; this.burn = 0; qYPR(this.q, yaw, 0, 0);
  }
  get speed() { return Math.hypot(this.vx, this.vz); }
  hurt(n) {
    if (this.wrecked) return;
    this.hp -= n;
    if (this.hp <= 0) { this.wrecked = true; this.burn = 12; explode(this.x, this.y + 1.2, this.z, this.kind === 'plane' ? 8 : 4.5, this); }
  }
  effects(dt) {
    if (this.burn > 0) { this.burn -= dt; if (Math.random() < .5) fire(this.x + rr(-1, 1), this.y + 1.4, this.z + rr(-1, 1), rr(.5, 1.2)); if (Math.random() < .4) smoke(this.x, this.y + 2, this.z, rr(1, 2), .12); }
    else if (this.hp < 40 && !this.wrecked && Math.random() < .2) smoke(this.x, this.y + 1.4, this.z, .8, .35);
  }
}

// ═══════════════════════════════ cars ═══════════════════════════════
export const CAR_STYLES = {
  sedan: { w: 1.9, h: .72, l: 4.4, cab: 2.2, cabH: .62, max: 44, acc: 9, r: 2.6 },
  hatch: { w: 1.8, h: .7, l: 3.8, cab: 2.0, cabH: .66, max: 38, acc: 8, r: 2.3 },
  van:   { w: 2.1, h: 1.5, l: 5, cab: 1.2, cabH: .5, max: 34, acc: 6, r: 2.9 },
  taxi:  { w: 1.9, h: .72, l: 4.5, cab: 2.2, cabH: .62, max: 42, acc: 9, r: 2.6 },
  sport: { w: 2, h: .55, l: 4.5, cab: 1.6, cabH: .45, max: 58, acc: 14, r: 2.6 },
  bus:   { w: 2.6, h: 2.8, l: 11, cab: 0, cabH: 0, max: 24, acc: 4, r: 6 },
  police:{ w: 1.95, h: .72, l: 4.6, cab: 2.2, cabH: .62, max: 50, acc: 11, r: 2.6 },
};
export class Car extends Vehicle {
  constructor(x, z, yaw, style = 'sedan', color = [.7, .1, .1]) {
    super('car', x, groundAt(x, z), z, yaw);
    this.style = style; this.st = CAR_STYLES[style]; this.color = color; this.radius = this.st.r;
    this.steer = 0; this.air = false; this.sink = 0; this.wheel = 0; this.horn = 0;
  }
  // ctl: throttle -1..1, steer -1..1 (right +), brake (handbrake) bool
  step(dt, ctl) {
    const st = this.st;
    if (this.wrecked || this.sink) ctl = IDLE;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), rx = -fz, rz = fx;
    let vf = this.vx * fx + this.vz * fz, vs = this.vx * rx + this.vz * rz;
    if (!this.air) {
      if (ctl.throttle > 0) vf += (vf < -.5 ? 18 : st.acc * (1 - clamp(vf / st.max, 0, 1) ** 2)) * ctl.throttle * dt;
      else if (ctl.throttle < 0) vf += (vf > .5 ? -18 : -6 * (vf > -12 ? 1 : 0)) * -ctl.throttle * dt;
      else vf -= Math.sign(vf) * Math.min(Math.abs(vf), (1.2 + Math.abs(vf) * .04) * dt);
      if (ctl.brake) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 9 * dt);
      this.steer += (ctl.steer * .6 / (1 + Math.abs(vf) / 16) - this.steer) * damp(8, dt);
      this.yaw -= vf * Math.tan(this.steer) / (st.l * .62) * dt;
      vs *= Math.exp(-(ctl.brake ? 1.6 : 9 - (S.wet || 0) * 4) * dt);
    }
    const nfx = Math.sin(this.yaw), nfz = Math.cos(this.yaw);
    this.vx = nfx * vf + -nfz * vs; this.vz = nfz * vf + nfx * vs;
    // move one axis at a time against buildings
    this.moveAxis(0, this.vx * dt); this.moveAxis(2, this.vz * dt);
    // ground, slopes and jumps
    const g = Math.max(groundAt(this.x, this.z, this.y + .8), supportBelow(this.x, this.z, this.y + .8, .8));
    const wl = water(this.x, this.z);
    if (this.y > g + .25) { this.air = true; this.vy -= 24 * dt; this.y += this.vy * dt; }
    if (this.y <= g + .25) {
      if (this.air && this.vy < -14) this.hurt(-this.vy * 1.5);
      if (g - this.y > 1.2) { this.vx *= -.3; this.vz *= -.3; }       // a kerb too high to climb
      else { this.y = g; this.vy = 0; this.air = false; }
    }
    // in the sea: float a moment, then sink
    if (g < wl - .6 && this.y < wl + .2) {
      this.sink += dt; this.y = Math.max(g, wl - .6 - this.sink * .7); this.vx *= Math.exp(-2 * dt); this.vz *= Math.exp(-2 * dt);
      if (Math.random() < .3) splash(this.x + rr(-1, 1), this.z + rr(-1, 1), 1, 2);
    }
    // body follows the ground
    const L = st.l * .4, W = st.w * .45;
    const gf = groundAt(this.x + nfx * L, this.z + nfz * L, this.y + 1), gb = groundAt(this.x - nfx * L, this.z - nfz * L, this.y + 1);
    const gl = groundAt(this.x - nfz * W, this.z + nfx * W, this.y + 1), gr = groundAt(this.x + nfz * W, this.z - nfx * W, this.y + 1);
    if (!this.air) {
      this.pitch += (clamp(Math.atan2(gf - gb, L * 2), -.5, .5) - this.pitch) * damp(10, dt);
      this.roll += (clamp(Math.atan2(gr - gl, W * 2), -.4, .4) - this.roll) * damp(10, dt);
    }
    qYPR(this.q, this.yaw, this.pitch, this.roll);
    this.wheel += vf * dt / .35;
    this.effects(dt);
  }
  moveAxis(axis, d) {
    if (!d) return;
    if (axis === 0) this.x += d; else this.z += d;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), h = this.st.l * .32, r = Math.min(1.05, this.st.w / 2);
    let b = null;
    for (const s of [-1, 0, 1]) {
      const px = this.x + fx * h * s, pz = this.z + fz * h * s;
      b = hit(px - r, this.y + .4, pz - r, px + r, this.y + this.st.h + .6, pz + r);
      if (b) break;
    }
    if (!b) return;
    if (axis === 0) this.x -= d; else this.z -= d;
    const v = axis === 0 ? this.vx : this.vz, impact = Math.abs(v);
    if (impact > 13) {
      const s = Math.sign(v);
      carve(this.x + (axis === 0 ? s * (h + 1.6) : 0), this.y + 1, this.z + (axis === 2 ? s * (h + 1.6) : 0), clamp(impact * .1, 1.5, 4), 10);
      this.hurt(impact * .9);
      S.shake = Math.max(S.shake, impact / 40);
      if (S.sound && this.driver === 'player') S.sound.crunch(impact);
    }
    if (axis === 0) this.vx *= -.25; else this.vz *= -.25;
  }
  draw(buf, sh, dist) {
    const st = this.st, c = this.wrecked ? [.12, .11, .1] : this.color;
    F.set(this.x, this.y, this.z, this.q);
    sh.add(this.x, this.y, this.z, this.yaw, st.w * .75, st.l * .6, .55);
    if (this.style === 'bus') {
      part(buf, F, 0, 1.75, 0, st.w, st.h, st.l, M.SOLID, c[0], c[1], c[2], null, .4);
      if (dist > 160) return;
      part(buf, F, 0, 2.2, .3, st.w + .04, 1, st.l - 1.6, M.GLASS, .2, .25, .3);
      part(buf, F, 0, 1.0, st.l / 2 - .2, st.w - .3, 1.4, .1, M.GLASS, .2, .25, .3);
      for (const z of [-3.6, 3.2]) for (const x of [-1.2, 1.2]) part(buf, F, x, .45, z, .35, .9, .9, M.SOLID, .06, .06, .06, null, 0, SH.CYLX);
      part(buf, F, 0, 3.15, 0, st.w - .2, .1, st.l - .4, M.SOLID, .9, .9, .9);
      return;
    }
    const by = .35 + st.h / 2;
    part(buf, F, 0, by, 0, st.w, st.h, st.l, M.SOLID, c[0], c[1], c[2], null, Math.min(.32, st.h * .45));
    if (st.cab) {
      part(buf, F, 0, .35 + st.h + st.cabH / 2, -.15, st.w - .16, st.cabH, st.cab, M.GLASS, .15, .18, .22, null, .22);
      part(buf, F, 0, .35 + st.h + st.cabH + .03, -.2, st.w - .26, .08, st.cab - .4, M.SOLID, c[0], c[1], c[2], null, .04);
    }
    if (dist > 140) return;
    const wz = st.l * .32;
    for (const z of [-wz, wz]) for (const x of [-st.w / 2 + .12, st.w / 2 - .12]) { part(buf, F, x, .35, z, .28, .7, .7, M.SOLID, .07, .07, .08, null, 0, SH.CYLX); if (dist < 40) part(buf, F, x * 1.04, .35, z, .26, .36, .36, M.METAL, .6, .6, .62, null, 0, SH.CYLX); }
    const lit = this.wrecked ? 0 : 1;
    part(buf, F, .6, by + .1, st.l / 2, .4, .16, .06, M.EMIT, lit, lit * .95, lit * .8);
    part(buf, F, -.6, by + .1, st.l / 2, .4, .16, .06, M.EMIT, lit, lit * .95, lit * .8);
    part(buf, F, .65, by + .1, -st.l / 2, .35, .14, .06, M.EMIT, .9 * lit, .05, .05);
    part(buf, F, -.65, by + .1, -st.l / 2, .35, .14, .06, M.EMIT, .9 * lit, .05, .05);
    if (this.style === 'taxi') part(buf, F, 0, .35 + st.h + st.cabH + .2, -.2, .7, .25, .3, M.EMIT, 1, .85, .3);
    if (this.style === 'police') {
      const on = (S.t * 4 | 0) % 2;
      part(buf, F, .35, .35 + st.h + st.cabH + .15, -.2, .5, .2, .3, M.EMIT, on ? 1 : .2, .05, .05);
      part(buf, F, -.35, .35 + st.h + st.cabH + .15, -.2, .5, .2, .3, M.EMIT, .05, .1, on ? .2 : 1);
    }
  }
}
const IDLE = { throttle: 0, steer: 0, brake: true };

// ═══════════════════════════════ boats ═══════════════════════════════
export const BOAT_TYPES = {
  speed:   { w: 2.4, l: 7.5, h: .9, draft: .25, max: 26, acc: 7, turn: 1.1, r: 4, color: [.95, .95, .95], trim: [.8, .15, .12] },
  fishing: { w: 3.4, l: 11, h: 1.6, draft: .6, max: 11, acc: 2.2, turn: .5, r: 6, color: [.2, .38, .6], trim: [.95, .95, .92] },
  sail:    { w: 2.8, l: 9, h: 1.1, draft: .5, max: 9, acc: 1.5, turn: .45, r: 5, color: [.96, .96, .94], trim: [.15, .25, .5] },
  ferry:   { w: 9, l: 36, h: 3.4, draft: 1.4, max: 10, acc: 1, turn: .16, r: 18, color: [.95, .95, .95], trim: [.12, .35, .62] },
  cargo:   { w: 18, l: 110, h: 7, draft: 3.5, max: 8, acc: .4, turn: .05, r: 55, color: [.15, .17, .2], trim: [.55, .12, .1] },
};
export class Boat extends Vehicle {
  constructor(x, z, yaw, type = 'speed') {
    super('boat', x, 0, z, yaw);
    this.type = type; this.bt = BOAT_TYPES[type]; this.radius = this.bt.r; this.color = this.bt.color;
    this.v = 0; this.rpm = 0; this.cargo = type === 'cargo' ? Array.from({ length: 30 }, () => [[.75, .3, .2], [.2, .45, .7], [.85, .65, .2], [.3, .6, .35], [.6, .6, .62]][Math.random() * 5 | 0]) : null;
  }
  step(dt, ctl) {
    const bt = this.bt;
    if (this.wrecked) ctl = IDLE;
    if (ctl.throttle > 0) this.v += bt.acc * ctl.throttle * (1 - clamp(this.v / bt.max, 0, 1) ** 2) * dt;
    else if (ctl.throttle < 0) this.v += (this.v > 0 ? -bt.acc * 1.5 : -bt.acc * .6 * (this.v > -bt.max * .3 ? 1 : 0)) * -ctl.throttle * dt;
    this.v -= this.v * (.15 + (ctl.brake ? .8 : 0)) * dt;
    const turn = -ctl.steer * bt.turn * clamp(Math.abs(this.v) / 3, 0, 1) * Math.sign(this.v || 1);
    this.yaw += turn * dt;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    // the hull slides a little in turns
    this.vx += (fx * this.v - this.vx) * damp(2.5, dt); this.vz += (fz * this.v - this.vz) * damp(2.5, dt);
    const nx = this.x + this.vx * dt, nz = this.z + this.vz * dt;
    // land and piers stop a hull
    const L = bt.l / 2;
    const bowX = nx + fx * L * Math.sign(this.v || 1), bowZ = nz + fz * L * Math.sign(this.v || 1);
    const ground = groundAt(bowX, bowZ, 1);
    const bump = ground > -bt.draft - .3 || hitPoint(bowX, .8, bowZ, .5);
    if (bump) {
      const imp = Math.abs(this.v);
      if (imp > 8) { this.hurt(imp * 1.2); S.shake = Math.max(S.shake, imp / 30); splash(bowX, bowZ, 10, 4); }
      this.v *= -.3; this.vx *= -.3; this.vz *= -.3;
    } else { this.x = nx; this.z = nz; }
    // ride the waves
    const sx = -fz * bt.w * .45, sz = fx * bt.w * .45;
    const hb = water(this.x + fx * L * .7, this.z + fz * L * .7), hs = water(this.x - fx * L * .7, this.z - fz * L * .7);
    const hl = water(this.x - sx, this.z - sz), hr = water(this.x + sx, this.z + sz);
    const sinkY = this.wrecked ? -Math.min(4, (12 - this.burn) * .4) : 0;
    const plane = this.type === 'speed' ? clamp(this.v / bt.max, 0, 1) * .14 : 0;
    this.y += ((hb + hs + hl + hr) / 4 - bt.draft + .15 + plane * 2 + sinkY - this.y) * damp(6, dt);
    const sizeDamp = clamp(12 / bt.l, .05, 1);
    this.pitch += ((Math.atan2(hb - hs, L * 1.4) * sizeDamp + plane) - this.pitch) * damp(4, dt);
    this.roll += ((Math.atan2(hl - hr, bt.w * .9) * sizeDamp - turn * Math.abs(this.v) * .012) - this.roll) * damp(4, dt);
    qYPR(this.q, this.yaw, this.pitch, this.roll);
    // wake and bow spray
    const sp = Math.abs(this.v);
    if (sp > 3 && Math.random() < sp / 30 * (this.type === 'speed' ? 2 : 1)) {
      splash(this.x - fx * L, this.z - fz * L, 1, 1 + sp * .08);
      if (this.type === 'speed') particle(3, this.x + fx * L * .6 + sx * rr(-1, 1), this.y, this.z + fz * L * .6 + sz * rr(-1, 1), rr(.2, .5), .9, .95, .97, -sx * 2 + rr(-1, 1), rr(1, 3), -sz * 2, rr(.4, .8));
    }
    this.effects(dt);
  }
  draw(buf, sh, dist) {
    const b = this.bt, c = this.wrecked ? [.15, .14, .13] : b.color, t = b.trim;
    F.set(this.x, this.y, this.z, this.q);
    const hy = b.h / 2;
    part(buf, F, 0, hy, 0, b.w, b.h, b.l * .82, M.SOLID, c[0], c[1], c[2], null, Math.min(b.w * .2, 1.2));
    part(buf, F, 0, hy * 1.05, b.l * .4, b.w * .98, b.h * .98, b.l * .3, M.SOLID, c[0], c[1], c[2], null, 0, SH.ELL);        // bow
    part(buf, F, 0, b.h * .2, 0, b.w + .04, b.h * .22, b.l * .82 + .04, M.SOLID, t[0], t[1], t[2], null, Math.min(b.w * .2, 1.2));            // waterline stripe
    if (dist > 400 && b.l < 30) return;
    switch (this.type) {
      case 'speed':
        part(buf, F, 0, b.h + .35, .8, b.w - .3, .6, .12, M.GLASS, .3, .4, .45);
        part(buf, F, 0, b.h + .1, -.8, b.w - .5, .3, 2.2, M.SOLID, .55, .35, .25);
        part(buf, F, 0, b.h * .8, -b.l * .43, .6, 1.2, .7, M.METAL, .1, .1, .12, null, .15);
        break;
      case 'fishing':
        part(buf, F, 0, b.h + 1.1, 1.6, b.w * .7, 2.2, 3, M.SOLID, .95, .95, .92);
        part(buf, F, 0, b.h + 1.5, 3.12, b.w * .6, .7, .05, M.GLASS, .2, .25, .3);
        part(buf, F, 0, b.h + 3.5, -1.5, .15, 7, .15, M.METAL, .3, .3, .3, null, 0, SH.CYLY);
        part(buf, F, 0, b.h + 5.6, -3, .1, .1, 3.5, M.METAL, .3, .3, .3, null, 0, SH.CYLZ);
        part(buf, F, 0, b.h + .3, -3, b.w * .6, .5, 2, M.SOLID, .2, .5, .35);
        break;
      case 'sail':
        part(buf, F, 0, b.h + 6.5, .8, .18, 13, .18, M.METAL, .7, .7, .7, null, 0, SH.CYLY);
        part(buf, F, 0, b.h + 6, -1.3, .06, 10, 4, M.SOLID, .96, .95, .9);
        part(buf, F, 0, b.h + 5.5, 2.8, .06, 9, 3.4, M.SOLID, .92, .9, .86);
        part(buf, F, 0, b.h + .4, -1.4, 1.8, .8, 2.4, M.SOLID, .85, .8, .7);
        break;
      case 'ferry':
        part(buf, F, 0, b.h + 1.5, -2, b.w - .6, 3, b.l * .62, M.SOLID, .95, .95, .95);
        part(buf, F, 0, b.h + 1.8, -2, b.w - .55, 1.1, b.l * .62 - .2, M.GLASS, .15, .25, .35);
        part(buf, F, 0, b.h + 4.2, 2, b.w - 2, 2.4, b.l * .3, M.SOLID, .95, .95, .95);
        part(buf, F, 0, b.h + 4.4, 2, b.w - 1.95, .9, b.l * .3 - .2, M.GLASS, .15, .25, .35);
        part(buf, F, 0, b.h + 6.5, -6, 2.2, 3.4, 2.2, M.SOLID, t[0], t[1], t[2], null, 0, SH.CYLY);
        part(buf, F, 0, b.h + 8.3, -6, 2.3, .5, 2.3, M.SOLID, .1, .1, .1, null, 0, SH.CYLY);
        break;
      case 'cargo':
        part(buf, F, 0, b.h + 7, -b.l * .38, b.w - 2, 14, 12, M.SOLID, .92, .92, .9);
        part(buf, F, 0, b.h + 11, -b.l * .38 + 6.05, b.w - 2.4, 1.4, .1, M.GLASS, .15, .2, .25);
        part(buf, F, 0, b.h + 16, -b.l * .38 - 3, 3.4, 6, 3.4, M.SOLID, t[0], t[1], t[2], null, 0, SH.CYLY);
        for (let i = 0; i < 30; i++) {
          const col = this.cargo[i], row = i % 3, bay = i / 3 | 0, lvl = (i * 7) % 3 === 0 ? 1 : 0;
          part(buf, F, (row - 1) * 5.2, b.h + 1.3 + lvl * 2.6, -b.l * .22 + bay * 7, 2.5, 2.6, 6.1, M.RIBBED, col[0], col[1], col[2]);
          if (dist > 300 && i > 8) break;
        }
        break;
    }
  }
}

// ═══════════════════════════════ planes ═══════════════════════════════
export const PLANES = {
  trainer: { name: 'Skylark trainer', mass: 1100, S: 16, T: 5600, P: 250000, jet: false, CLa: 4.8, CL0: .3, stall: .3, CD0: .032, K: .06,
    pitch: 1.3, rollR: 2.3, yawR: .5, gear: 1.25, span: 11, len: 8, color: [.92, .92, .9], trim: [.85, .2, .15], r: 6, rot: 26 },
  stunt: { name: 'Kestrel aerobatic', mass: 760, S: 10.5, T: 5000, P: 230000, jet: false, CLa: 4.6, CL0: .05, stall: .36, CD0: .028, K: .06,
    pitch: 2.2, rollR: 4.6, yawR: .9, gear: 1.15, span: 7.5, len: 6.5, color: [.95, .78, .1], trim: [.1, .1, .12], r: 5, rot: 24 },
  jet: { name: 'Vector jet', mass: 4200, S: 20, T: 30000, P: 0, jet: true, CLa: 3.9, CL0: .12, stall: .4, CD0: .021, K: .075,
    pitch: 1.6, rollR: 3.8, yawR: .5, gear: 1.6, span: 9, len: 14, color: [.55, .6, .65], trim: [.25, .3, .35], r: 8, rot: 62 },
};
export class Plane extends Vehicle {
  constructor(x, y, z, yaw, type = 'trainer') {
    super('plane', x, y, z, yaw);
    this.type = type; this.sp = PLANES[type]; this.radius = this.sp.r; this.color = this.sp.color;
    this.y = groundAt(x, z) + this.sp.gear;
    this.throttle = 0; this.onGround = true; this.om = [0, 0, 0]; this.prop = 0; this.airspeed = 0; this.alpha = 0; this.stall = false;
    this.home = [x, z, yaw];
  }
  // ctl: pitch (+ nose up), roll (+ right), yaw (+ right), throttle 0..1 target, brake
  step(dt, ctl) {
    if (this.wrecked) { this.effects(dt); return; }
    const n = Math.ceil(dt / (1 / 120)), h = dt / n;
    for (let i = 0; i < n && !this.wrecked; i++) this.sub(h, ctl);
    // derived angles for the HUD and the camera
    qRot(this.q, 0, 0, 1, _v);
    this.pitch = Math.asin(clamp(_v[1], -1, 1)); this.yaw = Math.atan2(_v[0], _v[2]);
    qRot(this.q, 1, 0, 0, _l); qRot(this.q, 0, 1, 0, _u);
    this.roll = Math.atan2(_l[1], _u[1]);
    this.prop += (5 + this.throttle * 60) * dt;
    this.effects(dt);
  }
  sub(dt, ctl) {
    const P = this.sp, q = this.q;
    if (ctl) this.throttle += clamp(ctl.throttle - this.throttle, -dt * .8, dt * .8);
    const f = qRot(q, 0, 0, 1, _v), u = qRot(q, 0, 1, 0, _u), l = qRot(q, 1, 0, 0, _l);
    const fx = f[0], fy = f[1], fz = f[2], ux = u[0], uy = u[1], uz = u[2], lx = l[0], ly = l[1], lz = l[2];
    const V = Math.hypot(this.vx, this.vy, this.vz);
    this.airspeed = V;
    const vf = this.vx * fx + this.vy * fy + this.vz * fz, vu = this.vx * ux + this.vy * uy + this.vz * uz, vl = this.vx * lx + this.vy * ly + this.vz * lz;
    const alpha = V > 3 ? Math.atan2(-vu, Math.max(vf, .1)) : 0, beta = V > 3 ? vl / V : 0;
    this.alpha = alpha;
    const rho = 1.225 * Math.exp(-Math.max(this.y, 0) / 9000), qd = .5 * rho * V * V;
    let CL = P.CL0 + P.CLa * alpha;
    const over = Math.abs(alpha) - P.stall;
    this.stall = over > 0 && V > 10 && !this.onGround;
    if (over > 0) CL = Math.sign(alpha) * Math.max(.3, (P.CL0 + P.CLa * P.stall) * (1 - over * 3));
    const CD = P.CD0 + P.K * CL * CL + (over > 0 ? over * 1.2 : 0) + Math.abs(beta) * .5;
    let Fx = 0, Fy = -P.mass * 9.81, Fz = 0;
    if (V > 1) {
      const ivx = this.vx / V, ivy = this.vy / V, ivz = this.vz / V;
      // lift: perpendicular to the airflow, in the plane of the wings' up vector
      const d = ux * ivx + uy * ivy + uz * ivz;
      let ldx = ux - ivx * d, ldy = uy - ivy * d, ldz = uz - ivz * d; const ll = Math.hypot(ldx, ldy, ldz) || 1;
      const Lf = qd * P.S * CL / ll, Df = qd * P.S * CD;
      Fx += ldx * Lf - ivx * Df; Fy += ldy * Lf - ivy * Df; Fz += ldz * Lf - ivz * Df;
      const side = -vl * V * P.mass * .012;                // fin keeps the nose into the wind
      Fx += lx * side; Fy += ly * side; Fz += lz * side;
    }
    const th = this.throttle;
    const T = P.jet ? (.05 + .95 * th) * P.T * (1 + .4 * clamp((th - .9) * 10, 0, 1)) * (V < 400 ? 1 : .5) : (.04 + .96 * th) * Math.min(P.T, P.P / Math.max(V, 6));
    Fx += fx * T; Fy += fy * T; Fz += fz * T;
    // control: commanded body rates, as effective as the airflow over the surfaces
    const eff = clamp(V / (P.rot * 1.1), 0, 1.25) * (this.stall ? .5 : 1);
    const c = ctl || NOCTL;
    const tp = c.pitch * P.pitch * eff - alpha * 2.2 * eff + (this.onGround ? 0 : 0);
    const tr = c.roll * P.rollR * eff;
    const ty = c.yaw * P.yawR * eff - beta * 3 * eff;
    const k = damp(this.onGround ? 4 : 6, dt);
    this.om[0] += (tp - this.om[0]) * k; this.om[1] += (ty - this.om[1]) * k; this.om[2] += (tr - this.om[2]) * k;
    // integrate rotation in body axes
    qAxis(_q, 1, 0, 0, -this.om[0] * dt); qMul(q, q, _q);
    qAxis(_q, 0, 1, 0, -this.om[1] * dt); qMul(q, q, _q);
    qAxis(_q, 0, 0, 1, this.om[2] * dt); qMul(q, q, _q);
    qNorm(q);
    this.vx += Fx / P.mass * dt; this.vy += Fy / P.mass * dt; this.vz += Fz / P.mass * dt;
    const nx = this.x + this.vx * dt, ny = this.y + this.vy * dt, nz = this.z + this.vz * dt;
    this.x = nx; this.y = ny; this.z = nz;
    // ground: wheels hold the plane up while it sits level enough
    const g = groundAt(this.x, this.z, this.y);
    const wl = water(this.x, this.z);
    if (this.y < wl + P.gear * .6 && g < wl - .3) return this.crash('Ditched in the sea');
    if (this.y - g <= P.gear) {
      const bank = Math.abs(this.roll), nose = this.pitch;
      if (!this.onGround && (this.vy < -7.5 || bank > .45 || nose < -.2 || nose > .45)) return this.crash(this.vy < -7.5 ? 'Landed too hard' : 'Caught a wing');
      this.y = g + P.gear; if (this.vy < 0) this.vy = 0;
      this.onGround = true;
      // rolling friction, brakes, nose-wheel steering, no sideways skid
      const hfx = Math.sin(this.yaw), hfz = Math.cos(this.yaw);
      let fwd = this.vx * hfx + this.vz * hfz;
      const brake = c.brake ? 6 : 0;
      fwd -= Math.sign(fwd) * Math.min(Math.abs(fwd), (.25 + brake + (this.throttle < .05 && Math.abs(fwd) < 1 ? 3 : 0)) * dt);
      this.vx = hfx * fwd; this.vz = hfz * fwd;
      const steer = -(c.yaw || c.roll * .7) * clamp(1.2 - Math.abs(fwd) / 40, .1, 1) * .7;
      qAxis(_q, 0, 1, 0, steer * dt * clamp(Math.abs(fwd) / 4, 0, 1) * Math.sign(fwd || 1)); qMul(q, _q, q);
      // keep wings level and the nose between the wheels and the tail
      this.levelOnGround(dt);
    } else this.onGround = false;
    // buildings and the ground under the nose and wingtips
    if (!this.onGround || this.speed > 10) {
      qRot(q, 0, 0, P.len * .5, _w);
      if (hitPoint(this.x + _w[0], this.y + _w[1], this.z + _w[2], .4)) return this.crash('Flew into a building');
      qRot(q, P.span * .45, 0, 0, _w);
      if (hitPoint(this.x + _w[0], this.y + _w[1], this.z + _w[2], .3) || hitPoint(this.x - _w[0], this.y - _w[1], this.z - _w[2], .3)) return this.crash('Clipped a building');
      if (this.y + _w[1] < groundAt(this.x + _w[0], this.z + _w[2]) - .2 || this.y - _w[1] < groundAt(this.x - _w[0], this.z - _w[2]) - .2) return this.crash('Wingtip hit the ground');
    }
  }
  levelOnGround(dt) {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const pitch = clamp(this.pitch, 0, .28);
    qYPR(_q, this.yaw, pitch, 0);
    const k = damp(8, dt), q = this.q;
    for (let i = 0; i < 4; i++) q[i] += (_q[i] - q[i]) * k;
    qNorm(q);
    this.om[2] *= .9;
  }
  crash(why) {
    if (this.wrecked) return;
    this.wrecked = true; this.burn = 14; this.why = why;
    explode(this.x, this.y + .5, this.z, 9, this);
    carve(this.x, this.y, this.z, 6, 20);
    this.vx *= .1; this.vy = 0; this.vz *= .1;
    this.y = Math.max(groundAt(this.x, this.z, this.y), -2);
    if (this.driver === 'player') toast(why, 3, 'bad');
    if (this.onCrash) this.onCrash(this);
  }
  draw(buf, sh, dist) {
    const P = this.sp, c = this.wrecked ? [.12, .11, .1] : P.color, t = this.wrecked ? c : P.trim;
    F.set(this.x, this.y, this.z, this.q);
    const g = groundAt(this.x, this.z, this.y);
    if (this.y - g < 40) sh.add(this.x, g, this.z, this.yaw, P.span * .4, P.len * .45, .5 * (1 - (this.y - g) / 40));
    if (P.jet) {
      part(buf, F, 0, .2, 0, 1.5, 1.5, P.len * .82, M.SOLID, c[0], c[1], c[2], null, 0, SH.CAPZ);
      part(buf, F, 0, .2, P.len * .42, 1, 1, 3, M.SOLID, c[0], c[1], c[2], null, 0, SH.CAPZ);
      part(buf, F, 0, .85, P.len * .2, .9, .8, 3, M.GLASS, .2, .3, .4, null, 0, SH.ELL);
      part(buf, F, 0, 0, -1, P.span, .2, 4.4, M.SOLID, c[0], c[1], c[2]);
      part(buf, F, 0, .1, -P.len * .38, 4.6, .14, 2, M.SOLID, c[0], c[1], c[2]);
      part(buf, F, 0, 1.6, -P.len * .36, .18, 2.6, 2.4, M.SOLID, t[0], t[1], t[2]);
      const ab = this.throttle > .9 && !this.wrecked ? 1 : 0;
      part(buf, F, 0, .1, -P.len * .4 - .4, 1, 1, .6, M.EMIT, .25 + ab * .9, .15 + ab * .45, .1 + ab * .2, null, 0, SH.CYLZ);
      if (ab) part(buf, F, 0, .1, -P.len * .4 - 2, .7, .7, 3, M.EMIT, 1, .6, .25, null, 0, SH.ELL);
    } else {
      part(buf, F, 0, .35, .4, 1.3, 1.4, P.len * .62, M.SOLID, c[0], c[1], c[2], null, 0, SH.CAPZ);
      part(buf, F, 0, .45, -P.len * .28, .75, .8, P.len * .48, M.SOLID, c[0], c[1], c[2], null, 0, SH.CAPZ);
      part(buf, F, 0, .95, .5, 1.1, .9, 2, M.GLASS, .25, .35, .45, null, 0, SH.ELL);
      part(buf, F, 0, 1.25, .3, P.span, .16, 1.5, M.SOLID, c[0], c[1], c[2], null, .07);
      part(buf, F, P.span * .45, 1.26, .3, P.span * .1, .16, 1.52, M.SOLID, t[0], t[1], t[2]);
      part(buf, F, -P.span * .45, 1.26, .3, P.span * .1, .16, 1.52, M.SOLID, t[0], t[1], t[2]);
      part(buf, F, 0, .4, -P.len * .48, 3.4, .1, 1, M.SOLID, c[0], c[1], c[2]);
      part(buf, F, 0, 1.1, -P.len * .48, .1, 1.5, 1.1, M.SOLID, t[0], t[1], t[2]);
      part(buf, F, 0, .35, P.len * .48 + .1, .5, .5, .6, M.METAL, .8, .8, .82, null, 0, SH.ELL);
      qAxis(_q, 0, 0, 1, this.prop);
      part(buf, F, 0, .3, P.len * .48 + .2, 2, .16, .05, M.SOLID, .1, .1, .1, _q);
    }
    if (dist < 200) {             // gear
      const gy = -P.gear + .35;
      part(buf, F, 0, gy + .3, P.len * .3, .12, P.gear - .3, .12, M.METAL, .3, .3, .3, null, 0, SH.CYLY);
      part(buf, F, 0, gy, P.len * .3, .2, .5, .5, M.SOLID, .06, .06, .06, null, 0, SH.CYLX);
      for (const s of [-1, 1]) {
        part(buf, F, s * 1.1, gy + .3, -.2, .12, P.gear - .3, .12, M.METAL, .3, .3, .3, null, 0, SH.CYLY);
        part(buf, F, s * 1.1, gy, -.2, .22, .55, .55, M.SOLID, .06, .06, .06, null, 0, SH.CYLX);
      }
    }
  }
}
const NOCTL = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: false };
