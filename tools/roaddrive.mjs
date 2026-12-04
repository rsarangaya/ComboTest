// Headless drive of every road with the real Car physics: node tools/roaddrive.mjs (SPD=18 target m/s). Reports roads not finished, airborne, off the line or crashed.
const R=new URL('../src/', import.meta.url).href;
const { generate, BLOCK } = await import(R+'world.js');
const { S, initGround } = await import(R+'common.js'); const { initCity } = await import(R+'city.js'); const { Car } = await import(R+'vehicles.js');
const w = generate(); S.world = w; initGround(w); S.cities = w.cities; initCity(w.buildings); S.wet = 0; S.vehicles = []; S.t = 0;
const lines = []; // {name, pts:[[x,z]...]}
const Sg = w.segs; let cur = [];
const flush = (n) => { if (cur.length) lines.push({ name: n, pts: cur }); cur = []; };
let k = 0; for (let o = 0; o < Sg.length; o += 6) { if (cur.length) { const p = cur[cur.length - 1]; if (Math.hypot(p[0] - Sg[o], p[1] - Sg[o + 2]) > .5) flush('highway ' + (k++)); } if (!cur.length) cur.push([Sg[o], Sg[o + 2]]); cur.push([Sg[o + 3], Sg[o + 5]]); } flush('highway ' + k);
const nH = lines.length;
w.cities.forEach(c => { for (let i = -c.R; i <= c.R; i++) { lines.push({ name: c.name + ' row ' + i, pts: [[c.cx + i * BLOCK, c.cz - c.R * BLOCK], [c.cx + i * BLOCK, c.cz + c.R * BLOCK]], city: c }); lines.push({ name: c.name + ' col ' + i, pts: [[c.cx - c.R * BLOCK, c.cz + i * BLOCK], [c.cx + c.R * BLOCK, c.cz + i * BLOCK]], city: c }); } });
const resample = (pts, st = 8) => { const out = []; for (let i = 0; i + 1 < pts.length; i++) { const [a, b] = [pts[i], pts[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let t = 0; t < L; t += st) out.push([a[0] + (b[0] - a[0]) * t / L, a[1] + (b[1] - a[1]) * t / L]); } out.push(pts[pts.length - 1]); return out; };
const TARGET = +process.env.SPD || 18, bad = [], summary = [];
for (const ln of lines) {
  const wp = resample(ln.pts), car = new Car(wp[0][0], wp[0][1], Math.atan2(wp[1][0] - wp[0][0], wp[1][1] - wp[0][1]), 'sedan');
  S.vehicles = [car]; let i = 1, t = 0, stuck = 0, air = 0, maxAir = 0, maxErr = 0, minSpd = 99, hp0 = car.hp, done = false, maxPitch = 0, scrape = 0;
  while (t < 400) {
    const dt = 1 / 30; t += dt; S.t = t;
    while (i < wp.length - 1 && Math.hypot(wp[i][0] - car.x, wp[i][1] - car.z) < 9) i++;
    const tx = wp[Math.min(i + 1, wp.length - 1)][0], tz = wp[Math.min(i + 1, wp.length - 1)][1];
    let da = Math.atan2(tx - car.x, tz - car.z) - car.yaw; da = Math.atan2(Math.sin(da), Math.cos(da));
    const sp = Math.hypot(car.vx, car.vz);
    car.step(dt, { throttle: sp < TARGET ? 1 : (sp > TARGET + 3 ? -.5 : 0), steer: Math.max(-1, Math.min(1, -da * 2.5)), brake: false });
    // lateral error to the polyline segment
    const a = wp[Math.max(0, i - 1)], b = wp[Math.min(i, wp.length - 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const err = Math.abs(((car.x - a[0]) * (b[1] - a[1]) - (car.z - a[1]) * (b[0] - a[0])) / L); if (err > maxErr) maxErr = err;
    if (car.air) air += dt; else { if (air > maxAir) maxAir = air; air = 0; }
    if (t > 3) { if (sp < 2) stuck += dt; else stuck = 0; minSpd = Math.min(minSpd, sp); }
    if (stuck > 4) break; if (car.wrecked) break;
    if (i >= wp.length - 1 && Math.hypot(wp[wp.length - 1][0] - car.x, wp[wp.length - 1][1] - car.z) < 10) { done = true; break; }
  }
  const lost = (hp0 ?? 0) - (car.hp ?? 0);
  const r = { name: ln.name, done, t: +t.toFixed(0), maxAir: +maxAir.toFixed(2), maxErr: +maxErr.toFixed(1), stuck: stuck > 4, wrecked: !!car.wrecked, hpLost: lost, at: [car.x | 0, car.z | 0] };
  summary.push(r); if (!done || maxAir > .35 || maxErr > 6 || lost > 0) bad.push(r);
}
console.log('lines driven', lines.length, '(', nH, 'highways )', 'finished', summary.filter(s => s.done).length);
console.log('problems:', bad.length); for (const b of bad.slice(0, 40)) console.log(JSON.stringify(b));
console.log('highways:'); for (const s of summary.slice(0, nH)) console.log(JSON.stringify(s));
