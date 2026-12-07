// Headless fall of a suited player from orbit to the ground, tether released. node tools/falltest.mjs
const R = new URL('../src/', import.meta.url).href;
const { generate } = await import(R + 'world.js'); const { S, initGround } = await import(R + 'common.js'); const { initCity } = await import(R + 'city.js');
const rw = await import(R + 'roundwalk.js'); const PL = await import(R + 'planet.js');
const w = generate(); S.world = w; initGround(w); S.cities = w.cities; initCity(w.buildings);
function fall(label, brake) {
  const C = PL.CENTRE, P = { x: 3000, y: C[1] + PL.PLANET.R + 150000, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, ground: false, hp: 100 };
  const ship = { x: P.x, y: P.y, z: P.z, q: [0, 0, 0, 1], sp: { gear: 1 } };
  rw.enterRound(P, ship, true); rw.round.tether = false; rw.suit.heat = 0;
  let t = 0, peak = 0, log = [];
  for (; t < 3000; t += 1 / 30) {
    const al = PL.nearestAlt(P.x, P.y, P.z), sp = Math.hypot(P.vx, P.vy, P.vz);
    const down = brake && al < 120000 && sp > 300 ? 1 : 0;                       // thrust against the fall while fast and high
    rw.stepRound(P, 1 / 30, { fwd: 0, side: 0, run: down, jump: false, up: down, down: 0 }, 0, 0);
    peak = Math.max(peak, rw.suit.heat);
    if (Math.floor(t) % 60 === 0 && Math.abs(t - Math.round(t)) < 1 / 60) log.push(`t${t.toFixed(0)} alt ${(al / 1000).toFixed(1)}km v ${sp.toFixed(0)} heat ${rw.suit.heat.toFixed(0)} chute ${rw.suit.chute.toFixed(1)}`);
    if (rw.round.burned || !rw.round.eva) break;
  }
  console.log(label, 'ended t', t.toFixed(0), 'burned', rw.round.burned, 'impact', rw.round.impact.toFixed(1), 'peak heat', peak.toFixed(0)); console.log(log.join('\n'));
}
fall('free fall'); fall('braking', true);
