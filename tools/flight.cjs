// Flight bot v2: the pilot runs inside the page once per frame and works the real key set (the same state the keyboard writes),
// because polling from outside over a software renderer is too slow (0.35 s per loop) to hold a bank angle.
module.exports = async (B) => {
  const { p, log } = B;
  await p.waitForTimeout(800);
  await p.evaluate(() => { const C = window.__combo; const v = C.S.vehicles.find(v => v.kind === 'plane' && v.type === 'trainer'); C.P.x = v.x + 6; C.P.z = v.z; C.enterVehicle(v); });
  await p.evaluate(() => {
    const C = window.__combo, A = C.S.world.airport, keys = C.keys, ap = window.__ap = { log: [], done: false, phase: 'taxi', k: 0 };
    const L = m => ap.log.push(`[t=${C.S.t.toFixed(0)}s ${ap.phase}] ${m}`), wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    const set = (c, on) => on ? keys.add(c) : keys.delete(c);
    const taxi = [[A.x - 80, -1340], [A.x - 80, A.z + 4], [A.x - A.len / 2 + 70, A.z + 4]];
    const wp = [[250, -1330, 150], [400, -650, 200], [-3000, -650, 200], [-3000, -1440, 130]];   // capture radius 260 m: a trainer in a 0.45 rad bank turns in about 375 m
    let pv = null, lastLog = -9, stalls = 0, lineT = 0, touched = false, tdT = 0;
    const att = (f, rollT, pitchT, dt) => {
      const rr = pv ? (f.roll - pv.roll) / dt : 0, pr = pv ? (f.pitch - pv.pitch) / dt : 0;
      const cr = (rollT - f.roll) * 2.4 - rr * .7, cp = (pitchT - f.pitch) * 3 - pr * .8;
      set('KeyD', cr > .12); set('KeyA', cr < -.12); set('KeyS', cp > .12); set('KeyW', cp < -.12);
    };
    let tPrev = C.S.t;
    const tick = () => {
      if (ap.done) { for (const c of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ControlLeft', 'Space']) set(c, false); return; }
      requestAnimationFrame(tick);
      const v = C.S.vehicle || (window.__pl && window.__pl.wrecked ? window.__pl : null); const t = C.S.t, dt = Math.max(1e-3, t - tPrev); if (t === tPrev) return; tPrev = t;
      if (!v || v.kind !== 'plane') { if (!window.__pl) return; }
      if (v && v.kind === 'plane') window.__pl = v;
      const f = window.__pl; if (f.wrecked) { L('CRASHED: ' + f.why + ` at ${f.x.toFixed(0)},${f.z.toFixed(0)} alt ${(f.y - A.y).toFixed(0)} as ${(f.airspeed * 3.6).toFixed(0)} km/h pitch ${f.pitch.toFixed(2)} roll ${f.roll.toFixed(2)}`); ap.done = true; ap.result = 'crashed'; return; }
      f.alt = f.y - A.y; const as = f.airspeed, gnd = f.onGround;
      if (f.stall) stalls++;
      if (t - lastLog > 3) { lastLog = t; L(`x ${f.x.toFixed(0)} z ${f.z.toFixed(0)} alt ${f.alt.toFixed(0)} ${(as * 3.6).toFixed(0)} km/h pitch ${f.pitch.toFixed(2)} roll ${f.roll.toFixed(2)} thr ${f.throttle.toFixed(2)} ${f.stall ? 'STALL' : ''}`); }
      const ph = ap.phase;
      if (ph === 'taxi') {
        const [tx, tz] = taxi[ap.k], d = Math.hypot(tx - f.x, tz - f.z);
        if (d < 14) { L(`taxi point ${ap.k + 1} reached`); if (++ap.k >= taxi.length) { ap.phase = 'line'; } }
        else { const err = wrap(f.yaw - Math.atan2(tx - f.x, tz - f.z)); set('KeyE', err > .06); set('KeyQ', err < -.06); set('ShiftLeft', as < 10); set('ControlLeft', as > 12); set('Space', as > 15); }
      } else if (ph === 'line') {
        const err = wrap(f.yaw - Math.PI / 2); set('ControlLeft', as > 3); set('Space', as > 3); set('KeyE', err > .04); set('KeyQ', err < -.04); set('ShiftLeft', as < 3 && Math.abs(err) > .04);
        if (Math.abs(err) < .1 && as < 14) { for (const c of ['KeyE', 'KeyQ', 'ControlLeft', 'Space', 'ShiftLeft']) set(c, false); ap.phase = 'takeoff'; L(`lined up at ${f.x.toFixed(0)},${f.z.toFixed(0)}`); ap.t0 = t; }
      } else if (ph === 'takeoff') {
        const lineErr = wrap(f.yaw - Math.PI / 2) + (f.z - A.z) * .004;
        set('ShiftLeft', true); set('ControlLeft', false);
        if (gnd) { set('KeyE', lineErr > .03); set('KeyQ', lineErr < -.03); set('KeyS', as > 27); set('KeyW', false); set('KeyD', false); set('KeyA', false); }
        else { set('KeyE', false); set('KeyQ', false); att(f, 0, .17, dt); }
        if (!gnd && f.alt > 25) { L(`airborne at x ${f.x.toFixed(0)}, ${(as * 3.6).toFixed(0)} km/h, ${(t - ap.t0).toFixed(0)} s after the roll began; runway end x ${A.x + A.len / 2}`); ap.phase = 'circuit'; ap.k = 0; }
        if (f.x > A.x + A.len / 2 + 60 && gnd) { L('ran off the end of the runway'); ap.done = true; ap.result = 'overrun'; }
      } else if (ph === 'circuit') {
        const [tx, tz, altT] = wp[ap.k], d = Math.hypot(tx - f.x, tz - f.z), err = wrap(f.yaw - Math.atan2(tx - f.x, tz - f.z));
        const rollT = clamp(err * 1.2, -.45, .45), pitchT = clamp((altT - f.alt) * .004 - f.vy * .004, -.1, .12);
        att(f, rollT, pitchT, dt); set('ShiftLeft', as < 40); set('ControlLeft', as > 47);
        if (d < 260) { L(`waypoint ${ap.k + 1} reached`); if (++ap.k >= wp.length) { ap.phase = 'final'; } }
      } else if (ph === 'final') {
        const thr = A.x - A.len / 2 + 200, dist = thr - f.x, altT = Math.max(2, dist * .05 + 4), lat = f.z - A.z;
        const hdg = Math.PI / 2 + clamp(lat * .004, -.35, .35), err = wrap(f.yaw - hdg), rollT = f.alt < 12 ? clamp(err * .8, -.08, .08) : clamp(err * 1.2, -.3, .3);
        let pitchT = clamp((altT - f.alt) * .012 - f.vy * .01, -.12, .14); if (f.alt < 7) pitchT = .07;
        const spd = f.alt < 25 ? 27 : 33;
        att(f, rollT, pitchT, dt); set('ShiftLeft', as < spd && f.alt > 3); set('ControlLeft', as > spd + 4 || f.alt <= 3);
        if (gnd) { touched = true; L(`TOUCHDOWN at x ${f.x.toFixed(0)} (runway ${A.x - A.len / 2}..${A.x + A.len / 2}), ${(as * 3.6).toFixed(0)} km/h, sink ${f.vy.toFixed(1)} m/s, lateral ${lat.toFixed(0)} m`); ap.phase = 'rollout'; tdT = t; for (const c of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ShiftLeft']) set(c, false); }
      } else if (ph === 'rollout') {
        const lineErr = wrap(f.yaw - Math.PI / 2) + (f.z - A.z) * .004; set('KeyE', lineErr > .03); set('KeyQ', lineErr < -.03); set('ControlLeft', false); set('Space', true);
        if (as < .6 || t - tdT > 40) { L(`stopped at x ${f.x.toFixed(0)} after ${(t - tdT).toFixed(0)} s, runway end ${A.x + A.len / 2}`); ap.done = true; ap.result = 'landed'; }
      }
      pv = { roll: f.roll, pitch: f.pitch };
      if (f.stall && ph === 'circuit') { set('KeyW', true); set('KeyS', false); }
    };
    requestAnimationFrame(tick);
  });
  let n = 0, last = 0;
  for (let i = 0; i < 900; i++) {
    await p.waitForTimeout(2000);
    const r = await p.evaluate(() => ({ log: window.__ap.log, done: window.__ap.done, result: window.__ap.result }));
    for (; last < r.log.length; last++) log(r.log[last]);
    if (r.done) { log('RESULT', r.result); break; }
  }
};
