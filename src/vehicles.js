// Cars, boats and planes: arcade-honest physics and box models.
// Local axes: +z forward, +y up, +x to the vehicle's left.
import { M } from './world.js';
import { pushTrunks, cityAt, onRoad, S, SH, Frame, part, qYPR, qMul, qAxis, qNorm, qRot, clamp, rr, damp, groundAt, water, wrapA, toast } from './common.js';
import { drawPerson, POSE } from './life.js';
import { hit, hitPoint, carve, explode, smoke, fire, splash, particle, supportBelow } from './city.js';

const F = new Frame();
const _tk = { x: 0, z: 0 };
const _v = [0, 0, 0], _w = [0, 0, 0], _u = [0, 0, 0], _l = [0, 0, 0], _q = [0, 0, 0, 1];
const QY90 = [0, Math.SQRT1_2, 0, Math.SQRT1_2];

class Vehicle {
  constructor(kind, x, y, z, yaw) {
    this.kind = kind; this.x = x; this.y = y; this.z = z; this.yaw = yaw; this.pitch = 0; this.roll = 0;
    this.vx = 0; this.vy = 0; this.vz = 0; this.q = [0, 0, 0, 1]; this.hp = 100; this.wrecked = false; this.gone = false;
    this.driver = null; this.burn = 0; qYPR(this.q, yaw, 0, 0);
  }
  get speed() { return Math.hypot(this.vx, this.vz); }
  hurt(n, why = 'blast') {
    if (this.wrecked) return;
    this.hp -= n; this.lastHurt = why;
    if (this.hp <= 0) { this.wrecked = true; this.burn = 12; explode(this.x, this.y + 1.2, this.z, this.kind === 'plane' ? 8 : 4.5, this); }
  }
  effects(dt) {
    if (this.burn > 0) { this.burn -= dt; if (Math.random() < .5) fire(this.x + rr(-1, 1), this.y + 1.4, this.z + rr(-1, 1), rr(.5, 1.2)); if (Math.random() < .4) smoke(this.x, this.y + 2, this.z, rr(1, 2), .12); }
    else if (this.hp < 40 && !this.wrecked && Math.random() < .2) smoke(this.x, this.y + 1.4, this.z, .8, .35);
  }
}

// ═══════════════════════════════ cars ═══════════════════════════════
// body: how it is drawn. w/h/l body size, cab/cabH/cz cabin length/height/offset, wr wheel radius, max speed (m/s), acc, r collision radius
export const CAR_STYLES = {
  sedan:  { body: 'car', w: 1.9, h: .72, l: 4.4, cab: 2.2, cabH: .62, cz: -.15, max: 44, acc: 9, r: 2.6 },
  hatch:  { body: 'car', w: 1.8, h: .7, l: 3.8, cab: 2.0, cabH: .66, cz: -.35, max: 38, acc: 8, r: 2.3 },
  wagon:  { body: 'car', w: 1.9, h: .72, l: 4.8, cab: 3.0, cabH: .64, cz: -.5, max: 42, acc: 8, r: 2.7 },
  coupe:  { body: 'car', w: 1.95, h: .6, l: 4.3, cab: 1.8, cabH: .5, cz: -.3, max: 52, acc: 11, r: 2.5 },
  muscle: { body: 'car', w: 2.0, h: .7, l: 5.0, cab: 1.8, cabH: .52, cz: -.7, max: 58, acc: 13, r: 2.8, stripes: true },
  sport:  { body: 'car', w: 2.0, h: .55, l: 4.5, cab: 1.6, cabH: .45, cz: -.25, max: 64, acc: 15, r: 2.6, spoiler: true },
  limo:   { body: 'car', w: 1.95, h: .75, l: 7.2, cab: 4.8, cabH: .6, cz: -.5, max: 40, acc: 6, r: 3.9 },
  taxi:   { body: 'car', w: 1.9, h: .72, l: 4.5, cab: 2.2, cabH: .62, cz: -.15, max: 42, acc: 9, r: 2.6, sign: true },
  police: { body: 'car', w: 1.95, h: .72, l: 4.6, cab: 2.2, cabH: .62, cz: -.15, max: 52, acc: 11, r: 2.6, siren: true },
  suv:    { body: 'car', w: 2.05, h: 1.0, l: 4.8, cab: 2.9, cabH: .78, cz: -.4, max: 44, acc: 9, r: 2.8, wr: .42, rack: true },
  pickup: { body: 'pickup', w: 2.0, h: .95, l: 5.4, cab: 1.9, cabH: .75, cz: .55, max: 40, acc: 8, r: 3, wr: .42 },
  van:    { body: 'van', w: 2.1, h: 1.9, l: 5, max: 34, acc: 6, r: 2.9, wr: .38 },
  ambulance: { body: 'van', w: 2.2, h: 2.1, l: 5.6, max: 42, acc: 8, r: 3.1, wr: .4, siren: true },
  truck:  { body: 'truck', w: 2.5, h: 2.7, l: 8, max: 30, acc: 4, r: 4.5, wr: .5 },
  bus:    { body: 'bus', w: 2.6, h: 2.9, l: 12, max: 24, acc: 4, r: 6.5, wr: .5 },
  double: { body: 'bus', w: 2.6, h: 4.3, l: 11, max: 22, acc: 3.5, r: 6, wr: .5, decks: 2 },
  coach:  { body: 'bus', w: 2.6, h: 3.4, l: 13, max: 32, acc: 4, r: 7, wr: .5, coach: true },
  moto:   { body: 'moto', w: .8, h: .9, l: 2.1, max: 60, acc: 17, r: 1.3, wr: .33 },
  scooter:{ body: 'moto', w: .7, h: .8, l: 1.8, max: 26, acc: 8, r: 1.2, wr: .26, scooter: true },
};
// Per-style tyre and chassis numbers, derived from the body size so every vehicle gets some.
const DRIVE = { hatch: 'f', sedan: 'f', wagon: 'f', taxi: 'f', van: 'f', ambulance: 'f', suv: 'a', coupe: 'r', muscle: 'r', sport: 'a', limo: 'r', police: 'r', pickup: 'r', truck: 'r', bus: 'r', double: 'r', coach: 'r' };
const GRIP = { sport: 1.5, coupe: 1.25, police: 1.15, muscle: 1.08, sedan: 1.05, hatch: 1.05, taxi: 1.02, suv: 1.0, wagon: .98, limo: .95, pickup: .95, van: .9, ambulance: .9, truck: .85, bus: .82, double: .78, coach: .85 };
export function carParams(st) {
  const style = Object.keys(CAR_STYLES).find(k => CAR_STYLES[k] === st) || 'sedan';
  const m = st.mass || st.w * st.l * (st.h + .8) * 95, L = st.l * .62, a = L * .46, b = L - a, tall = clamp((st.h - .7) / 3, 0, 1);
  return { m, L, a, b, I: m * (a * a + b * b) * .95, hc: .5 + st.h * .35, mu: GRIP[style] || 1, drive: DRIVE[style] || 'f', bias: .62,
    B: 10 - tall * 4.5, steerMax: st.body === 'bus' || st.body === 'truck' ? .42 : .55, steerV: 17 + tall * 6, assist: .65 };
}
export const isBus = c => c.kind === 'car' && c.st.body === 'bus';
export const isBike = c => c.kind === 'car' && c.st.body === 'moto';
export class Car extends Vehicle {
  constructor(x, z, yaw, style = 'sedan', color = [.7, .1, .1]) {
    super('car', x, groundAt(x, z), z, yaw);
    this.style = style; this.st = CAR_STYLES[style]; this.color = color; this.radius = this.st.r;
    this.steer = 0; this.air = false; this.sink = 0; this.wheel = 0; this.horn = 0; this.w = 0; this.ax = 0; this.slip = 0;
  }
  // ctl: throttle -1..1, steer -1..1 (right +), brake (handbrake) bool
  step(dt, ctl) {
    const st = this.st;
    if (this.wrecked || this.sink) ctl = IDLE;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), rx = -fz, rz = fx;
    let vf = this.vx * fx + this.vz * fz, vs = this.vx * rx + this.vz * rz;
    if (!this.air) {
      if (st.body === 'moto') {
        if (ctl.throttle > 0) vf += (vf < -.5 ? 18 : st.acc * (1 - clamp(vf / st.max, 0, 1) ** 2)) * ctl.throttle * dt;
        else if (ctl.throttle < 0) vf += (vf > .5 ? -18 : -6 * (vf > -12 ? 1 : 0)) * -ctl.throttle * dt;
        else vf -= Math.sign(vf) * Math.min(Math.abs(vf), (1.2 + Math.abs(vf) * .04) * dt);
        if (ctl.brake) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 9 * dt);
        this.steer += (ctl.steer * .6 / (1 + Math.abs(vf) / 16) - this.steer) * damp(8, dt);
        this.yaw -= vf * Math.tan(this.steer) / (st.l * (st.body === 'moto' ? .75 : .62)) * dt;
        vs *= Math.exp(-(ctl.brake ? 1.6 : 9 - (S.wet || 0) * 4) * dt);
      } else {
        this.dyn(dt, ctl);
        const gx = Math.sin(this.yaw), gz = Math.cos(this.yaw);
        vf = this.vx * gx + this.vz * gz; vs = -this.vx * gz + this.vz * gx;
      }
    } else this.w *= Math.exp(-.3 * dt);
    const nfx = Math.sin(this.yaw), nfz = Math.cos(this.yaw);
    this.vx = nfx * vf + -nfz * vs; this.vz = nfz * vf + nfx * vs;
    // move one axis at a time against buildings
    this.moveAxis(0, this.vx * dt); this.moveAxis(2, this.vz * dt);
    this.roundHit();
    // ground, slopes and jumps
    const g = Math.max(groundAt(this.x, this.z, this.y + .8), supportBelow(this.x, this.z, this.y + .8, .8));
    const wl = water(this.x, this.z);
    if (this.y > g + .25) { this.air = true; this.vy -= 24 * dt; this.y += this.vy * dt; }
    if (this.y <= g + .25) {
      if (this.air && this.vy < -14) this.hurt(-this.vy * 1.5, 'landing ' + (-this.vy).toFixed(0) + ' m/s');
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
      const lean = st.body === 'moto' ? (Math.abs(vf) < 1.5 ? -.12 : clamp(this.steer * vf / 9, -.75, .75)) : clamp(Math.atan2(gr - gl, W * 2), -.4, .4);
      this.roll += (lean - this.roll) * damp(st.body === 'moto' ? 6 : 10, dt);
    }
    qYPR(this.q, this.yaw, this.pitch, this.roll);
    this.wheel += vf * dt / .35;
    this.effects(dt);
  }
  // Tyre-force model (a bicycle model with weight transfer, a friction circle per axle and a saturating slip curve).
  // Speed-sensitive steering plus a light counter-steer assist keep it controllable on a keyboard.
  dyn(dt, ctl) {
    const st = this.st, P = this.prm || (this.prm = carParams(st));
    const n = Math.min(4, Math.ceil(dt / (1 / 90))), h = dt / n;
    const driven = this.driver === 'player';
    // surface grip: pavement 1, grass and dirt less, wet less again
    const paved = cityAt(this.x, this.z, 5) || onRoad(this.x, this.z), wet = S.wet || 0;
    const surf = paved ? 1 - .36 * wet : .66 - .12 * wet;
    this.surf = surf;
    for (let i = 0; i < n; i++) {
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
      let vf = this.vx * fx + this.vz * fz, vl = this.vx * fz - this.vz * fx;     // forward and leftward body speeds
      const av = Math.abs(vf), sg = vf < 0 ? -1 : 1;
      // steering: input scaled by speed, then rate-limited; assist steers toward the direction of travel when sliding
      const lim = P.steerMax / (1 + (av / P.steerV) ** 2);
      let tgt = -ctl.steer * lim;
      if (av > 4) tgt += clamp(Math.atan2(vl, av) * P.assist, -.3, .3) * Math.min(1, (av - 4) / 6) * sg;
      tgt = clamp(tgt, -P.steerMax, P.steerMax);
      const dl = -this.steer, rate = (Math.abs(tgt) > Math.abs(dl) && tgt * dl >= 0 ? 2.8 : 5) * h;
      this.steer = -(dl + clamp(tgt - dl, -rate, rate));
      const d = -this.steer;                                                        // front wheel angle, left +
      // loads
      const ax = this.ax || 0, fzF = clamp(P.m * 9.81 * P.b / P.L - P.m * ax * P.hc / P.L, P.m * 1.5, P.m * 8.3), fzR = P.m * 9.81 - fzF;
      // longitudinal demand
      let Fd = 0, Fb = 0;
      const thr = ctl.throttle;
      if (thr > 0 && vf > -.5) Fd = P.m * st.acc * (1 - clamp(vf / st.max, 0, 1) ** 2) * thr;
      else if (thr > 0) Fb = P.m * 12 * thr;                                       // pressing forward while rolling back
      else if (thr < 0 && vf > .5) Fb = P.m * 11 * -thr;
      else if (thr < 0) Fd = -P.m * 5.5 * (vf > -12 ? 1 : 0) * -thr;
      else Fd = -sg * Math.min(P.m * (1.2 + av * .04), P.m * av / h * .5);        // engine braking and rolling resistance
      let FxF = 0, FxR = 0;
      const hb = ctl.brake ? 1 : 0, hand = hb && driven && av > 5;
      const dF = P.drive === 'f' ? 1 : P.drive === 'r' ? 0 : .4;
      FxF = Fd * dF; FxR = Fd * (1 - dF);
      if (Fb) { FxF -= sg * Fb * P.bias; FxR -= sg * Fb * (1 - P.bias); }
      if (hb) FxR -= sg * P.m * (hand ? 4.4 : 9);
      const mu = P.mu * surf * 1.35, maxF = mu * fzF, maxR = mu * fzR;
      FxF = clamp(FxF, -maxF * .98, maxF * .98); FxR = clamp(FxR, -maxR * .98, maxR * .98);
      // slip angles and lateral forces, reduced by what the tyre is already spending on driving and braking
      const vr = Math.max(av, 2.2);
      const aF = Math.atan2(vl + P.a * this.w, vr) - sg * d, aR = Math.atan2(vl - P.b * this.w, vr);
      const lat = (al, B) => Math.sin(1.45 * Math.atan(B * al * 1.25));
      const FyF = -Math.sqrt(Math.max(0, maxF * maxF - FxF * FxF)) * lat(aF, P.B), FyR = -Math.sqrt(Math.max(0, maxR * maxR - FxR * FxR)) * lat(aR, P.B * 1.08);
      this.slip = Math.abs(aR) * clamp(av / 8, 0, 1);
      // equations of motion in the body frame
      const Fx = FxF * Math.cos(d) + FxR - FyF * Math.sin(d), Fy = FyF * Math.cos(d) + FyR + FxF * Math.sin(d);
      const N = P.a * (FyF * Math.cos(d) + FxF * Math.sin(d)) - P.b * FyR - this.w * P.I * .35 * Math.min(1, av / 15);
      const axn = Fx / P.m; this.ax += (axn - this.ax) * damp(9, h);
      let nvf = vf + (axn + vl * this.w) * h, nvl = vl + (Fy / P.m - vf * this.w) * h;
      if (Fd === 0 || Fb || hb) { if (nvf * vf < 0 || Math.abs(nvf) < .05) nvf = 0; }      // brakes hold, they never reverse the car
      this.w += N / P.I * h;
      // near walking pace the tyres can't define a slip angle: blend toward rolling without slipping
      const k = clamp((av - 1.5) / 5, 0, 1);
      if (k < 1) {
        const wk = nvf * Math.tan(d) / P.L;
        this.w += (wk - this.w) * (1 - k) * damp(10, h); nvl *= Math.exp(-(1 - k) * 12 * h);
      }
      if (!hand) nvl *= Math.exp(-1.6 * h * clamp(av / 9, 0, 1));          // the tyres bite: sideways speed bleeds off
      this.w = clamp(this.w, -3.2, 3.2);
      this.yaw += this.w * h;
      const gx = Math.sin(this.yaw), gz = Math.cos(this.yaw);
      this.vx = gx * nvf + gz * nvl; this.vz = gz * nvf - gx * nvl;
    }
    // tyre smoke and the odd chirp when the rear lets go
    if (this.slip > .2 && this.speed > 5 && Math.random() < .5) { const bx = this.x - Math.sin(this.yaw) * this.st.l * .4, bz = this.z - Math.cos(this.yaw) * this.st.l * .4; smoke(bx + rr(-.6, .6), this.y + .25, bz + rr(-.6, .6), rr(.4, .8), .4); }
    if (driven && S.sound && S.sound.skid) S.sound.skid(clamp((this.slip - .15) * 4, 0, 1));
  }
  // round obstacles (trees, the plaza fountain): push the body out and cancel the speed into them
  roundHit() {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), h = this.st.l * .32, r = Math.min(1.05, this.st.w / 2);
    for (let s = -1; s <= 1; s++) {
      const ox = this.x + fx * h * s, oz = this.z + fz * h * s;
      _tk.x = ox; _tk.z = oz; pushTrunks(_tk, r);
      const dx = _tk.x - ox, dz = _tk.z - oz; if (!dx && !dz) continue;
      this.x += dx; this.z += dz;
      const d = Math.hypot(dx, dz), nx = dx / d, nz = dz / d, vn = this.vx * nx + this.vz * nz;
      if (vn >= 0) continue;
      const impact = -vn;
      this.vx -= nx * vn * 1.25; this.vz -= nz * vn * 1.25; this.w *= .6;
      if (impact > 13) {
        this.hurt(impact * .9, 'crash ' + impact.toFixed(0) + ' m/s');
        S.shake = Math.max(S.shake, impact / 40);
        if (S.sound && this.driver === 'player') S.sound.crunch(impact);
      }
    }
  }
  touching() {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), h = this.st.l * .32, r = Math.min(1.05, this.st.w / 2);
    for (let s = -1; s <= 1; s++) {
      const px = this.x + fx * h * s, pz = this.z + fz * h * s;
      const b = hit(px - r, this.y + .4, pz - r, px + r, this.y + this.st.h + .6, pz + r);
      if (b) return b;
    }
    return null;
  }
  moveAxis(axis, d) {
    if (!d) return;
    // turning beside a wall can swing the body into it; then any move is allowed, so it can never be trapped
    const wasIn = !!this.touching();
    if (axis === 0) this.x += d; else this.z += d;
    const b = this.touching();
    if (!b || wasIn) return;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), h = this.st.l * .32;
    if (axis === 0) this.x -= d; else this.z -= d;
    const v = axis === 0 ? this.vx : this.vz, impact = Math.abs(v);
    if (this.st.body === 'moto' && impact > 8 && S.onBikeCrash) S.onBikeCrash(this, impact);
    if (impact > 13) {
      const s = Math.sign(v);
      carve(this.x + (axis === 0 ? s * (h + 1.6) : 0), this.y + 1, this.z + (axis === 2 ? s * (h + 1.6) : 0), clamp(impact * .1, 1.5, 4), 10);
      this.hurt(impact * .9, 'crash ' + impact.toFixed(0) + ' m/s');
      S.shake = Math.max(S.shake, impact / 40);
      if (S.sound && this.driver === 'player') S.sound.crunch(impact);
    }
    if (axis === 0) this.vx *= -.25; else this.vz *= -.25;
    this.w *= .5;
  }
  draw(buf, sh, dist) {
    const st = this.st, c = this.wrecked ? WRECK : this.color, wr = st.wr || .35;
    F.set(this.x, this.y, this.z, this.q);
    sh.add(this.x, this.y, this.z, this.yaw, st.w * .75, st.l * .6, .55);
    const lit = this.wrecked ? 0 : 1, far = dist > 140;
    let ly = wr + Math.min(st.h, 1) * .55, lx = st.w * .32;          // where the lights sit
    switch (st.body) {
      case 'car': {
        const by = wr + st.h / 2, top = wr + st.h;
        part(buf, F, 0, by, 0, st.w, st.h, st.l, M.SOLID, c[0], c[1], c[2], null, Math.min(.32, st.h * .42));
        part(buf, F, 0, top + st.cabH / 2, st.cz, st.w - .16, st.cabH, st.cab, M.GLASS, .15, .18, .22, null, .22);
        part(buf, F, 0, top + st.cabH + .03, st.cz - .05, st.w - .26, .08, st.cab - .4, M.SOLID, c[0], c[1], c[2], null, .04);
        if (far) break;
        if (st.stripes) for (const x of [-.22, .22]) { part(buf, F, x, top + .005, st.l * .25, .16, .01, st.l * .45, M.SOLID, .95, .95, .95); part(buf, F, x, top + st.cabH + .075, st.cz, .16, .01, st.cab - .5, M.SOLID, .95, .95, .95); }
        if (st.spoiler) { part(buf, F, 0, top + .32, -st.l / 2 + .25, st.w - .2, .06, .4, M.SOLID, .1, .1, .1); for (const x of [-.6, .6]) part(buf, F, x, top + .15, -st.l / 2 + .25, .06, .3, .1, M.SOLID, .1, .1, .1); }
        if (st.rack) for (const x of [-.6, .6]) part(buf, F, x, top + st.cabH + .14, st.cz, .06, .06, st.cab - .5, M.METAL, .25, .25, .25);
        if (st.sign) part(buf, F, 0, top + st.cabH + .2, st.cz - .05, .7, .25, .3, M.EMIT, 1, .85, .3);
        if (st.siren) siren(buf, 0, top + st.cabH + .15, st.cz - .05, .5);
        break;
      }
      case 'pickup': {
        const by = wr + st.h / 2, top = wr + st.h;
        part(buf, F, 0, by, 0, st.w, st.h, st.l, M.SOLID, c[0], c[1], c[2], null, .25);
        part(buf, F, 0, top + st.cabH / 2, st.cz, st.w - .16, st.cabH, st.cab, M.GLASS, .15, .18, .22, null, .18);
        part(buf, F, 0, top + st.cabH + .03, st.cz, st.w - .26, .08, st.cab - .3, M.SOLID, c[0], c[1], c[2], null, .04);
        if (far) break;
        const bz = -st.l / 2 + 1.25;
        part(buf, F, 0, top + .01, bz, st.w - .3, .02, 2.3, M.SOLID, .1, .1, .1);
        for (const x of [-st.w / 2 + .05, st.w / 2 - .05]) part(buf, F, x, top + .25, bz, .1, .5, 2.4, M.SOLID, c[0], c[1], c[2]);
        part(buf, F, 0, top + .25, -st.l / 2 + .05, st.w, .5, .1, M.SOLID, c[0], c[1], c[2]);
        break;
      }
      case 'van': {
        const by = wr + .1 + st.h / 2, amb = this.style === 'ambulance';
        part(buf, F, 0, by, 0, st.w, st.h, st.l, M.SOLID, c[0], c[1], c[2], null, .3);
        part(buf, F, 0, wr + st.h * .72, st.l / 2 - .02, st.w - .25, st.h * .32, .08, M.GLASS, .15, .18, .22, null, .05);
        if (far) break;
        for (const x of [-st.w / 2, st.w / 2]) part(buf, F, x, wr + st.h * .72, st.l * .3, .03, st.h * .3, st.l * .25, M.GLASS, .15, .18, .22);
        if (amb) { for (const x of [-st.w / 2 - .005, st.w / 2 + .005]) part(buf, F, x, wr + st.h * .45, -.2, .02, .28, st.l * .8, M.SOLID, .85, .1, .1); siren(buf, 0, wr + .1 + st.h + .1, st.l * .3, .7); }
        part(buf, F, 0, wr + st.h * .55, -st.l / 2 - .01, .02, st.h * .7, .02, M.SOLID, .1, .1, .1);
        ly = wr + .6;
        break;
      }
      case 'truck': {
        const cz = st.l / 2 - 1.15;
        part(buf, F, 0, wr + .2 + 1, cz, st.w, 2, 2.3, M.SOLID, c[0], c[1], c[2], null, .3);
        part(buf, F, 0, wr + 1.75, st.l / 2 - .02, st.w - .3, .8, .08, M.GLASS, .15, .18, .22, null, .05);
        const cargo = this.cargo || (this.cargo = [[.95, .95, .93], [.85, .2, .15], [.2, .4, .7], [.95, .75, .2]][Math.abs(this.x * 7 | 0) % 4]);
        part(buf, F, 0, wr + .35 + st.h / 2, -1.25, st.w + .1, st.h, st.l - 2.5, M.RIBBED, cargo[0], cargo[1], cargo[2], null, .1);
        if (!far) part(buf, F, 0, wr + .15, -1.2, st.w - .3, .3, st.l - 2.5, M.METAL, .2, .2, .22);
        ly = wr + .7;
        break;
      }
      case 'bus': {
        const by = .35 + st.h / 2, decks = st.decks || 1;
        part(buf, F, 0, by, 0, st.w, st.h, st.l, M.SOLID, c[0], c[1], c[2], null, .4);
        for (let d = 0; d < decks; d++) part(buf, F, 0, (st.coach ? 2.3 : 2) + d * 2.05, -.3, st.w + .03, st.coach ? 1.1 : 1.05, st.l - 2.4, M.GLASS, .16, .2, .25);
        part(buf, F, 0, 1.4 + (decks - 1) * .6, st.l / 2 + .01, st.w - .25, 1.9 + (decks - 1) * 1.2, .06, M.GLASS, .16, .2, .25);
        if (far) break;
        part(buf, F, 0, st.h + .05, st.l / 2 + .02, st.w - .7, .3, .04, M.EMIT, 1, .75, .2);
        if (!st.coach) for (const z of [st.l * .38, -st.l * .02]) part(buf, F, -st.w / 2 - .01, 1.35, z, .03, 2.1, 1.1, M.GLASS, .1, .12, .15);
        else for (const x of [-st.w / 2 - .01, st.w / 2 + .01]) { part(buf, F, x, .85, 0, .02, .9, st.l - 4, M.RIBBED, c[0] * .8, c[1] * .8, c[2] * .8); part(buf, F, x, 1.55, 0, .02, .12, st.l - .4, M.SOLID, .1, .3, .6); }
        part(buf, F, 0, .35 + st.h + .2, -st.l * .2, st.w - .6, .4, 2.2, M.SOLID, .8, .8, .8, null, .1);
        ly = .9; lx = st.w * .35;
        break;
      }
      case 'moto': return this.drawBike(buf, sh, dist, c, lit);
    }
    if (!far) {
      const wz = st.body === 'bus' ? st.l * .32 : st.l * .32, wy = st.body === 'bus' ? .5 : wr;
      const axles = st.body === 'truck' ? [st.l / 2 - 1.2, -st.l / 2 + 1.6, -st.l / 2 + 2.8] : [wz, -wz];
      for (const z of axles) for (const x of [-st.w / 2 + .12, st.w / 2 - .12]) {
        part(buf, F, x, wy, z, .3, wy * 2, wy * 2, M.SOLID, .07, .07, .08, null, 0, SH.CYLX);
        if (dist < 40) part(buf, F, x * 1.04, wy, z, .28, wy, wy, M.METAL, .6, .6, .62, null, 0, SH.CYLX);
      }
    }
    for (const x of [-lx, lx]) {
      part(buf, F, x, ly, st.l / 2, .38, .16, .06, M.EMIT, lit, lit * .95, lit * .8);
      part(buf, F, x, ly, -st.l / 2, .34, .14, .06, M.EMIT, .9 * lit, .05, .05);
    }
  }
  drawBike(buf, sh, dist, c, lit) {
    const st = this.st, wr = st.wr, sc = st.scooter;
    for (const z of [-st.l * .34, st.l * .34]) part(buf, F, 0, wr, z, .13, wr * 2, wr * 2, M.SOLID, .06, .06, .07, null, 0, SH.CYLX);
    if (sc) {
      part(buf, F, 0, wr + .1, -.05, .4, .12, st.l * .6, M.SOLID, c[0], c[1], c[2], null, .05);
      part(buf, F, 0, wr + .5, st.l * .3, .45, .8, .14, M.SOLID, c[0], c[1], c[2], null, .07);
      part(buf, F, 0, wr + .35, -st.l * .2, .5, .45, .7, M.SOLID, c[0], c[1], c[2], null, 0, SH.ELL);
      part(buf, F, 0, wr + .62, -st.l * .15, .3, .1, .6, M.SOLID, .1, .1, .1, null, .04);
    } else {
      part(buf, F, 0, wr + .2, 0, .3, .38, .55, M.METAL, .35, .35, .37, null, .06);
      part(buf, F, 0, wr + .5, .25, .36, .3, .62, M.SOLID, c[0], c[1], c[2], null, 0, SH.ELL);
      part(buf, F, 0, wr + .52, -.35, .28, .12, .7, M.SOLID, .08, .08, .08, null, .05);
      part(buf, F, 0, wr + .3, -st.l * .34 + .2, .2, .08, .5, M.SOLID, c[0], c[1], c[2], null, .03);
      qAxis(_q, 1, 0, 0, -.4);
      part(buf, F, 0, wr + .45, st.l * .3, .07, .75, .07, M.METAL, .5, .5, .52, _q, 0, SH.CYLY);
    }
    part(buf, F, 0, wr + .85, st.l * .26, .7, .05, .05, M.METAL, .3, .3, .3, null, 0, SH.CYLX);
    part(buf, F, 0, wr + .72, st.l * .4, .18, .18, .12, M.EMIT, lit, lit, lit * .85, null, 0, SH.ELL);
    part(buf, F, 0, wr + .5, -st.l * .45, .15, .08, .05, M.EMIT, .9 * lit, .05, .05);
    // the rider sits on it and leans with it
    const rider = this.driver === 'player' ? S.player.look : this.driver === 'ai' ? this.look : null;
    if (rider && !this.wrecked) { qRot(this.q, 0, wr + .02, -.3, _w); drawPerson(buf, null, this.x + _w[0], this.y + _w[1], this.z + _w[2], this.yaw, POSE.RIDE, 0, rider, dist, this.q); }
  }
}
const WRECK = [.12, .11, .1];
function siren(buf, x, y, z, w) {
  const on = (S.t * 4 | 0) % 2;
  part(buf, F, x + w * .3, y, z, w * .5, .18, .3, M.EMIT, on ? 1 : .2, .05, .05);
  part(buf, F, x - w * .3, y, z, w * .5, .18, .3, M.EMIT, .05, .1, on ? .2 : 1);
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
    const dir = Math.sign(this.v || 1), bowX = nx + fx * L * dir, bowZ = nz + fz * L * dir;
    let bump = groundAt(bowX, bowZ, 1) > -bt.draft - .3 || hitPoint(bowX, .8, bowZ, .5);
    if (!bump && this.type !== 'ferry') {            // the rest of the hull in the direction of travel too (the ferry docks alongside a pier on purpose): a long ship no longer swings its side through a pier or the shore
      const rx = -fz, rz = fx, hw = bt.w / 2;
      for (const k of [.66, .33, 0]) { for (const sd of [-1, 1]) { const px = nx + fx * L * k * dir + rx * hw * sd, pz = nz + fz * L * k * dir + rz * hw * sd; if (groundAt(px, pz, 1) > -bt.draft - .3 || hitPoint(px, .8, pz, .4)) { bump = true; break; } } if (bump) break; }
    }
    if (bump) {
      const imp = Math.abs(this.v);
      if (imp > 8) { this.hurt(imp * 1.2, 'hull ' + imp.toFixed(0)); S.shake = Math.max(S.shake, imp / 30); splash(bowX, bowZ, 10, 4); }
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
