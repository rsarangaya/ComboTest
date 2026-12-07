// Headless flight test of the airtest flight model inside this game: node tools/flighttest.mjs [trainer|stunt|jet]
const R = new URL('../src/', import.meta.url).href;
const { generate } = await import(R + 'world.js'); const { S, initGround } = await import(R + 'common.js'); const { initCity } = await import(R + 'city.js'); const { Plane } = await import(R + 'vehicles.js');
const w = generate(); S.world = w; initGround(w); S.cities = w.cities; initCity(w.buildings); S.vehicles = []; S.t = 0; S.rough = .3; S.wet = 0;
const A = w.airport, type = process.argv[2] || 'trainer';
const p = new Plane(A.x - 420, 0, A.z, Math.PI / 2, type); S.vehicles = [p]; p.driver = 'player';
const dt = 1 / 60, log = []; let t = 0, rot = false, took = null;
const ctl = { pitch: 0, roll: 0, yaw: 0, throttle: 1, brake: false };
for (; t < 90; t += dt) {
  S.t = t;
  const spd = p.airspeed, agl = p.y - 0;
  if (!rot && spd > (type === 'jet' ? 62 : 28)) { rot = true; }
  ctl.pitch = rot ? (p.pitch < (type === 'jet' ? .22 : .16) ? .6 : -.2) : 0;
  if (t > 55) { ctl.throttle = .25; }
  p.step(dt, ctl);
  if (rot && !took && !p.onGround) took = t;
  if (Math.round(t / dt) % 600 === 0) log.push(`t${t.toFixed(0)} alt ${p.y.toFixed(0)} v ${p.airspeed.toFixed(0)} m/s pitch ${(p.pitch * 57.3).toFixed(0)} roll ${(p.roll * 57.3).toFixed(0)} x ${(p.x - A.x).toFixed(0)} z ${(p.z - A.z).toFixed(0)} gnd ${p.onGround} stall ${p.stall}`);
  if (p.wrecked) { log.push('CRASH: ' + p.why + ' at t=' + t.toFixed(1)); break; }
}
console.log(type, 'lift-off at', took && took.toFixed(1) + ' s', '\n' + log.join('\n'));
