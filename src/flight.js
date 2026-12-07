// Light-aircraft flight model (Cessna-172-ish): 6-DOF rigid body, linear aero coefficients with a
// stall model, propeller thrust curve, spring/damper landing gear and ground friction.
// Body axes: +X right, +Y up, forward = -Z.  Units are SI.
import { Vector3, Quaternion, Matrix4 } from './fmath.js';

const G = 9.81, GDEF = { g: G, x: 0, y: -1, z: 0 };
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const V3 = (x, y, z) => new Vector3(x, y, z);
const BASE = {
  name: 'Skylark 172', desc: 'Friendly trainer. Stable, forgiving and easy to land.', stats: { speed: 2, agility: 3, ease: 5 },
  engine: 'prop', pfactor: 0.05, thrustFall: 1e9, ab: 0,
  mass: 1100, S: 16.2, b: 11.0, c: 1.49,
  Ixx: 1825, Iyy: 2667, Izz: 1285, // pitch(x), yaw(y), roll(z) inertias
  CL0: 0.31, CLa: 4.6, aStall: 0.42, CD0: 0.036, K: 0.062,
  Cm0: 0.062, Cma: -0.89, Cmq: -22, Cmde: 1.1,   // Cm0 > 0: hands-off trim speed ~ 85 kt; power then changes climb rate, the stick changes speed
  Clp: -0.9, Clb: -0.02, Clda: 0.30,
  Cnb: 0.075, Cnr: -0.45, Cndr: 0.2, Cnda: 0.03, CYb: 0.31,
  maxElev: 0.40, maxAil: 0.30, maxRud: 0.42, slip: 500,
  thrustStatic: 3300, power: 150000,
  wheels: [ // contact points (bottom of tyre), spring k, damping c
    { name: 'nose', p: V3(0, -1.4, -1.95), k: 55000, c: 5500, steer: true },
    { name: 'left', p: V3(-1.3, -1.4, 0.25), k: 85000, c: 8000, brake: true },
    { name: 'right', p: V3(1.3, -1.4, 0.25), k: 85000, c: 8000, brake: true },
    { name: 'tail', p: V3(0, -0.45, 4.9), k: 140000, c: 18000, skid: true }, // tail-cone skid: scrapes instead of crashing
  ],
  hard: [V3(0, -0.2, -3.1), V3(-5.5, 0.7, 0.0), V3(5.5, 0.7, 0.0), V3(0, -0.75, 0.2)], // touching the ground here = crash
  maxStroke: 0.42, radius: 4.3, cgh: 1.4, spawnX: -110.5, body: [-3.4, 5.0, 0.8], exit: [-3.4, 1.0], camDist: 11.5, camH: 3.2,
};
export const SPECS = {
  cessna: BASE,
  stunt: {
    ...BASE, name: 'Kestrel X', desc: 'Light aerobatic plane. Twitchy and powerful, happy upside down.', stats: { speed: 3, agility: 5, ease: 3 },
    mass: 760, S: 10.5, b: 7.4, c: 1.45, Ixx: 650, Iyy: 900, Izz: 480, CL0: 0.0, CLa: 4.4, aStall: 0.46, CD0: 0.028, K: 0.06,
    Cm0: 0.055, Cma: -1.0, Cmq: -24, Cmde: 1.35, maxElev: 0.45, Clp: -1.0, Clb: -0.03, Clda: 0.36, maxAil: 0.45, Cnb: 0.09, Cndr: 0.14, maxRud: 0.45,
    thrustStatic: 4000, power: 180000,
    wheels: [
      { name: 'nose', p: V3(0, -1.25, -1.6), k: 45000, c: 4500, steer: true },
      { name: 'left', p: V3(-1.2, -1.25, 0.2), k: 70000, c: 6500, brake: true },
      { name: 'right', p: V3(1.2, -1.25, 0.2), k: 70000, c: 6500, brake: true },
      { name: 'tail', p: V3(0, -0.4, 4.1), k: 110000, c: 14000, skid: true },
    ],
    hard: [V3(0, -0.1, -2.7), V3(-3.7, 0.5, 0), V3(3.7, 0.5, 0), V3(0, -0.6, 0.2)],
    radius: 3.6, cgh: 1.25, spawnX: -111, body: [-2.8, 4.2, 0.8], exit: [-3.0, 1.0], camDist: 10, camH: 2.8,
  },
  jet: {
    ...BASE, name: 'Vector F-9', desc: 'Fast jet with afterburner. Needs a long runway and a steady hand.', stats: { speed: 5, agility: 4, ease: 2 },
    engine: 'jet', pfactor: 0, thrustStatic: 26000, ab: 0.5, thrustFall: 480, slip: 0,
    mass: 4200, S: 20, b: 8.4, c: 2.7, Ixx: 16000, Iyy: 32000, Izz: 9000, CL0: 0.12, CLa: 3.9, aStall: 0.5, CD0: 0.021, K: 0.075,
    Cm0: 0.02, Cma: -0.8, Cmq: -30, Cmde: 1.15, maxElev: 0.35, Clp: -0.9, Clb: -0.035, Clda: 0.20, maxAil: 0.35, Cnb: 0.09, Cnr: -0.3, Cndr: 0.10, Cnda: 0.02, maxRud: 0.3,
    wheels: [
      { name: 'nose', p: V3(0, -1.6, -4.2), k: 150000, c: 16000, steer: true },
      { name: 'left', p: V3(-1.5, -1.6, 0.8), k: 300000, c: 30000, brake: true },
      { name: 'right', p: V3(1.5, -1.6, 0.8), k: 300000, c: 30000, brake: true },
      { name: 'tail', p: V3(0, -0.9, 6.4), k: 220000, c: 22000, skid: true },
    ],
    hard: [V3(0, 0, -6.8), V3(-4.2, 0, 1.5), V3(4.2, 0, 1.5), V3(0, -1.1, 0)], maxStroke: 0.45,
    radius: 6, cgh: 1.6, spawnX: -108.5, body: [-6.4, 6.4, 1.2], exit: [-3.6, 1.0], camDist: 18, camH: 4.5,
  },

};

const _up = new Vector3(), _ea = new Vector3(), _no = new Vector3(), _pw = new Vector3(), _bm = new Matrix4();
const _gT = new Vector3(), _vp = new Vector3(), _Fw = new Vector3(), _tq = new Vector3(), _aero = new Vector3(), _nn = [0, 1, 0];
const _g = new Vector3(), _v = new Vector3(), _w = new Vector3(), _f = new Vector3(), _l = new Vector3(), _n = new Vector3();
const _r = new Vector3(), _F = new Vector3(), _t = new Vector3(), _q = new Quaternion(), _qi = new Quaternion();

export class Flight {
  /** @param world {height(x,z), normalAt(x,z,out), surfaceAt(x,z), collide(x,y,z,r)->null|{nx,nz,pen}} */
  constructor(world) {
    this.world = world;
    this.pos = new Vector3(); this.vel = new Vector3(); this.quat = new Quaternion();
    this.omega = new Vector3(); // body-frame angular rate (rad/s)
    this.up = new Vector3(0, 1, 0); this.east = new Vector3(1, 0, 0); this.north = new Vector3(0, 0, -1); this.rad = 0; this.alt = 0;
    this.spec = SPECS.cessna; this.wind = new Vector3(); this.turb = 0; this._gt = Math.random() * 100; this.gust = new Vector3();
    this.reset(new Vector3(0, 100, 0), 0);
  }

  reset(pos, yaw, speed = 0) {
    this.pos.copy(pos); this._frame();
    const fwd = _g.copy(this.east).multiplyScalar(Math.sin(yaw)).addScaledVector(this.north, Math.cos(yaw));   // yaw = compass heading
    _bm.makeBasis(_r.crossVectors(fwd, this.up), this.up, _v.copy(fwd).negate()); this.quat.setFromRotationMatrix(_bm);
    this.vel.copy(fwd).multiplyScalar(speed);
    this.omega.set(0, 0, 0);
    this.elev = 0; this.ail = 0; this.rud = 0; this.flaps = 0; this.flapsTarget = 0; this.throttle = 0;
    this.compress = [0, 0, 0, 0]; this.wheelSpin = [0, 0, 0, 0]; this.steerAngle = 0;
    this.crashed = null; this.onGround = false; this.stalled = false; this.stallWarn = false;
    this.holdPitch = null; this.touchdown = 0; this.gLoad = 1; this.rpm = 700;
    this.airspeed = 0; this.alpha = 0; this.beta = 0; this.bank = 0; this.pitch = 0; this.heading = yaw;
    this.agl = 0; this.vs = 0; this.groundSpeed = 0; this.shake = 0;
    this._derive(); this.onGround = this.agl < this.spec.cgh + 0.25 && speed < 3;
  }

  /** Local frame at the aircraft: up (radial), east, north, radius and altitude above sea level. */
  _frame() {
    const F = this._fr || (this._fr = { alt: 0 }); F.up = this.up; F.east = this.east; F.north = this.north;
    this.world.frameAt(this.pos, F); this.alt = F.alt; this.rad = F.alt;      // flat world: the "radius" of a point is its height above sea level
  }
  _derive() {
    this._frame();
    _f.set(0, 0, -1).applyQuaternion(this.quat);
    _r.set(1, 0, 0).applyQuaternion(this.quat);
    _n.set(0, 1, 0).applyQuaternion(this.quat);
    const up = this.up;
    this.pitch = Math.asin(clamp(_f.dot(up), -1, 1));
    this.bank = Math.atan2(-_r.dot(up), _n.dot(up));
    this.heading = Math.atan2(_f.dot(this.east), _f.dot(this.north));
    this.vs = this.vel.dot(up);
    this.groundSpeed = Math.sqrt(Math.max(0, this.vel.lengthSq() - this.vs * this.vs));
    this.agl = this.rad - this.world.groundRs(this.pos.x, this.pos.y, this.pos.z);
  }

  setSpec(id) { this.spec = SPECS[id] || SPECS.cessna; }

  /** Restore a saved state (position, orientation, velocity). */
  restore(pos, quat, vel) { this.reset(pos, 0); this.quat.copy(quat); this.vel.copy(vel); this._derive(); }

  forward(out = new Vector3()) { return out.set(0, 0, -1).applyQuaternion(this.quat); }
  camUp(out = new Vector3()) { return out.set(0, 1, 0).applyQuaternion(this.quat); }

  step(dt, input) {
    if (this.crashed) return;
    const h = 1 / 120;
    let t = dt;
    while (t > 1e-6) { const d = Math.min(h, t); this._sub(d, input); t -= d; if (this.crashed) break; }
    this._derive();
  }

  _sub(dt, input) {
    const P = this.spec, q = this.quat; this._frame(); const alt = this.alt, up = this.up;
    const gv = this.world.gravityAt ? this.world.gravityAt(this.pos.x, this.pos.y, this.pos.z) : GDEF, gm = gv.g;
    _qi.copy(q).invert();
    // ---- body-frame air data (relative to the moving air: wind + turbulence)
    this._gt += dt; const gt = this._gt, tb = this.turb * 5;
    this.gust.set(Math.sin(gt * 0.9 + 1) * Math.sin(gt * 0.37), Math.sin(gt * 1.3) * Math.sin(gt * 0.53 + 2) + 0.5 * Math.sin(gt * 2.9), Math.cos(gt * 0.7) * Math.sin(gt * 0.29)).multiplyScalar(tb);
    const wk = this.onGround ? 0.3 : 1;   // wind matters far less to a plane held down by its wheels
    const vrel = _g.copy(this.vel).addScaledVector(this.wind, -wk).addScaledVector(this.gust, -wk);
    const vb = _v.copy(vrel).applyQuaternion(_qi);
    const V = vb.length();
    this.airspeed = V;
    const alpha = V > 2 ? Math.atan2(-vb.y, -vb.z) : 0;
    const beta = V > 2 ? Math.asin(clamp(vb.x / V, -1, 1)) : 0;
    this.alpha = alpha; this.beta = beta;
    const rho = 1.225 * Math.exp(-Math.max(alt, 0) / 9000);
    const qd = 0.5 * rho * V * V;

    // ---- pilot input + assist
    let pitchCmd = input.pitch, rollCmd = input.roll, yawCmd = input.yaw;
    // assist: 0 = off (full manual), 1 = wings-level only, 2 = full (level + pitch hold + soft stall limiter)
    const ass = input.assist | 0, airborne = !this.onGround && V > 26;
    if (ass > 0 && airborne) {
      if (ass === 2 && rollCmd * this.bank > 0) rollCmd *= 1 - smooth(0.85, 1.15, Math.abs(this.bank));
      if (Math.abs(rollCmd) < 0.03) rollCmd += clamp(-this.bank * (ass === 2 ? 1.5 : 0.9) + this.omega.z * 0.35, -1, 1);
      if (ass === 2) {
        if (Math.abs(pitchCmd) < 0.03 && Math.abs(this.bank) < 1.25) {
          const bk = 1 / Math.max(Math.cos(this.bank), 0.3) - 1;      // extra lift needed in a bank
          if (this.holdPitch === null) this.holdPitch = clamp(this.pitch - 0.2 * bk, -0.17, 0.30);
          pitchCmd += clamp(2.2 * (this.holdPitch + 0.2 * bk - this.pitch) - 0.7 * this.omega.x, -1, 1);
        } else this.holdPitch = null;
        if (alpha > 0.30) pitchCmd -= (alpha - 0.30) * 4;
      } else this.holdPitch = null;
    } else this.holdPitch = null;
    if (input.autoRudder && !this.onGround && V > 20) yawCmd += clamp(beta * 7, -0.5, 0.5);
    pitchCmd = clamp(pitchCmd + (input.trim || 0), -1, 1); rollCmd = clamp(rollCmd, -1, 1); yawCmd = clamp(yawCmd, -1, 1);

    // smooth control surfaces (rate limited)
    const rate = (cur, tgt, r) => cur + clamp(tgt - cur, -r * dt, r * dt);
    this.elev = rate(this.elev, pitchCmd, 7);
    this.ail = rate(this.ail, rollCmd, 9);
    this.rud = rate(this.rud, yawCmd, 7);
    this.flapsTarget = input.flaps;
    this.flaps = rate(this.flaps, this.flapsTarget, 0.35);
    this.throttle = rate(this.throttle, input.throttle, 1.5);
    this.rpm += ((700 + this.throttle * 2000 + clamp(V - 20, 0, 60) * 3 * this.throttle) - this.rpm) * Math.min(1, dt * 3);

    // ---- aerodynamics
    const a0 = -P.CL0 / P.CLa;
    const ap = alpha - a0; // angle from zero lift
    const as = P.aStall;
    const absA = Math.abs(ap);
    let CLw;
    if (absA <= as) CLw = P.CLa * ap;
    else {
      const ex = absA - as, s = smooth(0, 0.14, ex);
      const post = P.CLa * as * (1 - 0.26 * s);
      const plate = Math.sin(2 * absA) * 1.0;
      CLw = Math.sign(ap) * (post + (plate - post) * smooth(0.35, 0.9, ex));
    }
    const ghc = this.world.groundRs(this.pos.x, this.pos.y, this.pos.z), hw = Math.max(this.rad - ghc - P.cgh * 0.8, 0), gev = Math.exp(-hw / (0.3 * P.b)); // ground effect factor 1 -> 0 as the wing climbs away
    const CL = (CLw + 0.55 * this.flaps) * (1 + 0.14 * gev);
    const stallBlend = smooth(as - 0.06, as + 0.1, absA);
    this.stalled = stallBlend > 0.4 && V > 5;
    this.stallWarn = (ap > as - 0.07) && V > 8 && !this.onGround;
    let CD = P.CD0 + P.K * (1 - 0.45 * gev) * CL * CL + 0.07 * this.flaps + stallBlend * 1.1 * Math.sin(ap) * Math.sin(ap) + 0.6 * Math.sin(beta) * Math.sin(beta);

    _F.set(0, 0, 0);
    if (V > 1.5) {
      const vhat = _w.copy(vrel).multiplyScalar(1 / V);
      const right = _r.set(1, 0, 0).applyQuaternion(q);
      const liftDir = _l.crossVectors(right, vhat);
      const ll = liftDir.length(); if (ll > 1e-4) liftDir.multiplyScalar(1 / ll);
      _F.addScaledVector(liftDir, qd * P.S * CL);
      _F.addScaledVector(vhat, -qd * P.S * CD);
      _F.addScaledVector(right, -P.CYb * beta * qd * P.S);
    }
    // thrust (propeller: constant power at speed, static-thrust capped)
    const dens = Math.pow(rho / 1.225, 0.8);
    const th = this.throttle;
    const T = P.engine === 'prop'
      ? (0.03 + 0.97 * th) * Math.min(P.thrustStatic, P.power / Math.max(V, 5)) * dens - (1 - th) * (1 - th) * 0.5 * rho * V * V * 0.2 // idle prop windmilling drag
      : (0.04 + 0.96 * th) * P.thrustStatic * Math.max(0.15, 1 - V / P.thrustFall) * (1 + P.ab * smooth(0.88, 1, th)) * dens; // jets: afterburner at the top of the throttle
    _f.set(0, 0, -1).applyQuaternion(q);
    _F.addScaledVector(_f, T);
    _aero.copy(_F);

    // ---- aerodynamic moments (body frame)
    const Vs = Math.max(V, 14);
    const qc = 0.5 * rho * (V * V + P.slip * this.throttle); // control effectiveness incl. prop wash
    const qS = qd * P.S, qcS = qc * P.S;
    const w = this.omega;
    const aEff = clamp(alpha, -0.7, 0.7);
    const Mx = qS * P.c * (P.Cm0 + P.Cma * aEff + P.Cmq * w.x * P.c / (2 * Vs) - 0.05 * this.flaps) + qcS * P.c * P.Cmde * this.elev * P.maxElev;
    const Mz = qS * P.b * (-P.Clb * beta + P.Clp * w.z * P.b / (2 * Vs)) - qcS * P.b * P.Clda * this.ail * P.maxAil;
    const My = qS * P.b * (-P.Cnb * beta + P.Cnr * w.y * P.b / (2 * Vs) + P.Cnda * this.ail * 0.4) - qcS * P.b * P.Cndr * this.rud * P.maxRud
      + T * P.pfactor * (1 - smooth(10, 45, V)) * (this.onGround ? 0 : 1);   // P-factor / torque: yaws left on full-power takeoff
    const torque = _t.set(Mx, My, Mz);

    // ---- gravity
    _F.x += gv.x * P.mass * gm; _F.y += gv.y * P.mass * gm; _F.z += gv.z * P.mass * gm;

    // ---- landing gear & ground
    let contacts = 0, worstStroke = 0;
    const steerIn = input.steer;
    const wb = Math.abs(P.wheels[1].p.z - P.wheels[0].p.z), gs = this.groundSpeed, steerAngle = steerIn * Math.min(0.52, Math.atan(0.3 * G * wb / Math.max(gs * gs, 4)));   // at most ~0.3 g of lateral acceleration
    this.steerAngle = steerAngle;
    const gT = _gT.set(0, 0, 0), low = this.rad - ghc < 45; // nothing to touch when high up
    for (let i = 0; i < P.wheels.length; i++) {
      const wh = P.wheels[i];
      if (!low) { this.compress[i] = 0; continue; }
      _r.copy(wh.p).applyQuaternion(q);            // CG -> wheel (world orientation)
      const px = this.pos.x + _r.x, py = this.pos.y + _r.y, pz = this.pos.z + _r.z;
      const rw = this.world.pointAlt(px, py, pz);
      const gh = this.world.groundR(px, py, pz), gk = this.world.G.kind, d = gh - rw;
      if (d <= 0) { this.compress[i] += (0 - this.compress[i]) * Math.min(1, dt * 20); continue; }
      contacts++;
      const n = this.world.groundNormal(px, py, pz, _nn);
      _n.set(n[0], n[1], n[2]);
      // velocity of contact point
      const wWorld = _w.copy(w).applyQuaternion(q);
      const vp = _vp.crossVectors(wWorld, _r).add(this.vel);
      const vn = vp.dot(_n);
      const stroke = Math.min(d, P.maxStroke * 1.5);
      worstStroke = Math.max(worstStroke, d);
      let N = wh.k * stroke - wh.c * (vn > 0 ? 2.2 : 1) * vn;   // oleo struts damp the rebound harder: no bouncing
      if (d > P.maxStroke) N += 600000 * (d - P.maxStroke);
      N = Math.max(N, 0);
      this.compress[i] = Math.min(d, P.maxStroke);
      // wheel basis on ground plane
      _f.set(0, 0, -1).applyQuaternion(q);
      if (wh.steer) { _f.applyAxisAngle(_n.set(0, 1, 0).applyQuaternion(q), -steerAngle); _n.set(n[0], n[1], n[2]); }
      _f.addScaledVector(_n, -_f.dot(_n)).normalize();
      _l.crossVectors(_n, _f).normalize();           // lateral (right-hand)
      const vf = vp.dot(_f), vl = vp.dot(_l);
      let mu = gk === 1 ? 0.9 : gk === 0 ? 0.6 : 0.5;
      let rolling = gk === 1 ? 0.018 : gk === 0 ? 0.08 : 0.24;   // wild terrain: long grass and soft ground drag the wheels, you can barely get up to flying speed   // asphalt / mowed grass / long wild grass
      if (wh.skid) { mu = 0.3; rolling = 0.3; }
      if (wh.mu) mu = wh.mu; if (wh.roll) rolling = wh.roll;
      if (wh.brake) rolling += input.brake * 0.28;
      if (this.throttle < 0.12 && Math.abs(vf) < 1.2 && wh.brake && input.brake >= 0) rolling = Math.max(rolling, 0.8); // parking brake
      const Ff = -Math.tanh(vf / 0.6) * rolling * N;
      const slip = Math.atan2(vl, Math.max(Math.abs(vf), 1.5)), latMu = gk === 1 ? 0.5 : gk === 0 ? 0.38 : 0.3;
      const Fl = -clamp(slip / (wh.steer ? 0.08 : 0.05), -1, 1) * latMu * N;   // cornering force builds with slip angle; max ~0.5 g
      this.wheelSpin[i] = vf;
      const F = _Fw.copy(_n).multiplyScalar(N).addScaledVector(_f, Ff).addScaledVector(_l, Fl);
      _F.add(F);
      gT.add(_tq.crossVectors(_r, F));
    }
    this.onGround = contacts > 0;
    if (contacts > 0 && !this._wasGround) this.touchdown = Math.max(0, -this.vel.dot(up));
    this._wasGround = contacts > 0;
    torque.add(gT.applyQuaternion(_qi));
    if (worstStroke > P.maxStroke + 0.18) {
      const level = Math.abs(this.bank) < 0.5 && Math.abs(this.pitch) < 0.4;
      this._crash(level && this.vel.dot(up) > -9 ? 'Hard landing - gear collapsed' : 'Crashed into the ground'); return;
    }

    // ---- hard points / water / obstacles
    if (low) for (const hp of P.hard) {
      _r.copy(hp).applyQuaternion(q);
      const px = this.pos.x + _r.x, py = this.pos.y + _r.y, pz = this.pos.z + _r.z;
      const rw = this.world.pointAlt(px, py, pz), gh = this.world.groundRs(px, py, pz);
      if (rw < gh - 0.05) { this._crash(gh < this.world.sea + 0.5 ? 'Crashed into the sea' : 'Crashed'); return; }
    }
    if (low) for (const wh of P.wheels) {
      _r.copy(wh.p).applyQuaternion(q);
      const rw = this.world.pointAlt(this.pos.x + _r.x, this.pos.y + _r.y, this.pos.z + _r.z);
      if (rw < this.world.sea - 0.2 && this.world.groundRs(this.pos.x + _r.x, this.pos.y + _r.y, this.pos.z + _r.z) < this.world.sea + 0.05) { this._crash('Ditched in the sea'); return; }
    }
    const hit = this.world.collide ? this.world.collide(this) : null;
    if (hit) {
      if (hit.solid) { this._crash('Collided with a building'); return; }
      this.pos.x += hit.nx * hit.pen; this.pos.y += hit.ny * hit.pen; this.pos.z += hit.nz * hit.pen;
      const vin = -(this.vel.x * hit.nx + this.vel.y * hit.ny + this.vel.z * hit.nz);
      if (vin > 0) {
        if (vin > 7) { this._crash('Collided with a building'); return; }
        this.vel.x += hit.nx * vin; this.vel.y += hit.ny * vin; this.vel.z += hit.nz * vin;
      }
    }

    // ---- integrate
    this.vel.addScaledVector(_F, dt / P.mass);
    this.pos.addScaledVector(this.vel, dt);
    // Euler's rigid-body equation in body frame
    const Ix = P.Ixx, Iy = P.Iyy, Iz = P.Izz;
    const gyroX = (Iy - Iz) * w.y * w.z, gyroY = (Iz - Ix) * w.z * w.x, gyroZ = (Ix - Iy) * w.x * w.y;
    w.x += ((torque.x - gyroX) / Ix) * dt;
    w.y += ((torque.y - gyroY) / Iy) * dt;
    w.z += ((torque.z - gyroZ) / Iz) * dt;
    _q.set(w.x * dt * 0.5, w.y * dt * 0.5, w.z * dt * 0.5, 1);
    q.multiply(_q).normalize();

    // load factor (for camera shake / HUD)
    const aOnly = _aero.multiplyScalar(1 / (P.mass * gm)).applyQuaternion(_qi);
    this.gLoad += (aOnly.y + (this.onGround ? 1 : 0) - this.gLoad) * Math.min(1, dt * 6);
    this.shake = this.stalled ? 1 : this.stallWarn ? 0.35 : 0;
  }

  _crash(reason) {
    this.crashed = reason;
    this.vel.set(0, 0, 0); this.omega.set(0, 0, 0);
  }
}


