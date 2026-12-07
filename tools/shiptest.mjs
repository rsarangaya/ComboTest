// Headless flight of the starship: lift off the pad, climb out of the atmosphere, pulse to the moon and land on it. node tools/shiptest.mjs
const R = new URL('../src/', import.meta.url).href;
const { generate } = await import(R + 'world.js'); const { S, initGround, qRot } = await import(R + 'common.js'); const { initCity } = await import(R + 'city.js'); const { Plane, Starship } = await import(R + 'vehicles.js');
const P = await import(R + 'planet.js');
const w = generate(); S.world = w; initGround(w); S.cities = w.cities; initCity(w.buildings); S.vehicles = []; S.t = 0; S.rough = .3; S.wet = 0;
const sp = w.spawns.planes.find(p => p[4] === 'ship'); const p = new Plane(sp[0], 0, sp[2], sp[3], 'ship'); S.vehicles = [p]; p.driver = 'player';
console.log('is a starship:', p instanceof Starship, 'y', p.y.toFixed(1), 'on ground', p.onGround);
const dt = 1 / 60, ctl = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: false }, f = [0, 0, 0], u = [0, 0, 0], l = [0, 0, 0];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), log = [];
const point = (d) => { qRot(p.q, 0, 0, 1, f); qRot(p.q, 0, 1, 0, u); qRot(p.q, 1, 0, 0, l); const L = Math.hypot(...d) || 1, e = [d[0] / L, d[1] / L, d[2] / L];
  const eu = e[0] * u[0] + e[1] * u[1] + e[2] * u[2], el = e[0] * l[0] + e[1] * l[1] + e[2] * l[2], ef = e[0] * f[0] + e[1] * f[1] + e[2] * f[2];
  ctl.pitch = clamp(eu * 3 + (ef < 0 ? 1 : 0), -1, 1); ctl.yaw = clamp(-el * 3, -1, 1); return ef; };
let t = 0, phase = 'pad', tPhase = 0, landed = null;
const moonC = P.MOON.pos, moonAlt = () => Math.hypot(p.x - moonC[0], p.y - moonC[1], p.z - moonC[2]) - P.MOON.R;
for (; t < 400; t += dt) {
  S.t = t; tPhase += dt;
  const alt = p.alt, spd = p.airspeed;
  if (phase === 'pad') { ctl.throttle = .6; if (tPhase > 4) { phase = 'climb'; tPhase = 0; log.push(`t${t.toFixed(0)} lifted off: alt ${p.agl.toFixed(0)} m above ground, speed ${spd.toFixed(0)} m/s`); } }
  else if (phase === 'climb') {                       // nose to the local up and burn
    ctl.throttle = 1; ctl.brake = alt > 3000; qRot(p.q, 0, 0, 1, f); point([p.x, p.y + 150000, p.z]);
    if (alt > 100000) { phase = 'cruise'; tPhase = 0; log.push(`t${t.toFixed(0)} in space: alt ${(alt / 1000).toFixed(0)} km, speed ${spd.toFixed(0)} m/s`); }
  } else if (phase === 'cruise') {                    // point at the moon and pulse
    const d = [moonC[0] - p.x, moonC[1] - p.y, moonC[2] - p.z]; const ef = point(d); ctl.throttle = 1; ctl.brake = ef > .98 && moonAlt() > 60000;
    if (moonAlt() < 50000) { phase = 'approach'; tPhase = 0; log.push(`t${t.toFixed(0)} at the moon: ${(moonAlt() / 1000).toFixed(0)} km up, speed ${spd.toFixed(0)} m/s`); }
  } else if (phase === 'approach') {
    const d = [moonC[0] - p.x, moonC[1] - p.y, moonC[2] - p.z]; point(d); ctl.brake = false;
    ctl.throttle = moonAlt() > 3000 ? .6 : moonAlt() > 60 ? .1 : 0;
    if (p.onGround && spd < 1) { landed = t; break; }
  }
  p.step(dt, ctl);
  if (p.wrecked) { log.push('CRASH ' + p.why + ' t=' + t.toFixed(0) + ' phase ' + phase + ' alt ' + alt.toFixed(0)); break; }
  if (Math.round(t / dt) % 1200 === 0) log.push(`t${t.toFixed(0)} ${phase} alt ${(alt / 1000).toFixed(1)} km speed ${spd.toFixed(0)} m/s throttle ${p.throttle.toFixed(2)} limit ${(p.speedLimit / 1000).toFixed(1)} km/s`);
}
console.log(log.join('\n')); console.log('end', phase, 't', t.toFixed(0), landed ? `landed on the moon at t=${landed.toFixed(0)}` : 'not landed', 'moon alt', moonAlt().toFixed(0));
