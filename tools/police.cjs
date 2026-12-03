// Play-test: crimes raise a wanted level, patrol cars come and chase, officers arrest a player who stands still,
// a player who gets out of sight is forgotten, and the police station can be entered.
module.exports = async (B) => {
  const { p, log } = B, ev = (f, a) => p.evaluate(f, a);
  await p.waitForTimeout(2500);
  const snap = () => ev(() => { const C = window.__combo, S = C.S, P = C.P; const h = S.vehicle || P;
    const cops = S.vehicles.filter(c => c.ai && c.style === 'police' && c.ai.chase && !c.gone);
    return { t: +S.t.toFixed(0), wanted: S.wanted, heat: +S.heat.toFixed(0), chasers: cops.length, nearest: cops.length ? Math.round(Math.min(...cops.map(c => Math.hypot(c.x - h.x, c.z - h.z)))) : -1,
      out: cops.filter(c => c.ai.copOut).length, money: document.getElementById('money').innerText, mode: S.mode, hp: Math.round(C.P.hp), star: document.getElementById('wanted').className.includes('hidden') ? '' : document.querySelector('#wanted span').textContent,
      toast: S.msg?.text || '', x: Math.round(h.x), z: Math.round(h.z) }; });
  const stations = await ev(() => window.__combo.S.buildings.filter(b => b.police).map(b => ({ name: b.name, x: Math.round(b.x), z: Math.round(b.z), door: !!b.door })));
  log('stations:', JSON.stringify(stations));
  await ev(async () => { const qm = await import('./src/quests.js'); qm.Q.main = 12; qm.Q.money = 500; });

  // 1. a crime, and the response
  log('start', JSON.stringify(await snap()));
  await ev(() => window.__combo.S.crime(40));
  log('after crime', JSON.stringify(await snap()));
  let busted = false;
  for (let i = 0; i < 40 && !busted; i++) {
    await p.waitForTimeout(2000);
    const s = await snap();
    if (i % 3 === 0 || /Busted/.test(s.toast)) log('  ', JSON.stringify(s));
    if (/Busted/.test(s.toast)) busted = true;
  }
  log('busted:', busted, JSON.stringify(await snap()));

  // 2. get away: teleport far from any road, wait it out
  await ev(() => window.__combo.S.crime(40));
  await p.waitForTimeout(1000);
  log('crime 2', JSON.stringify(await snap()));
  await ev(() => { const C = window.__combo; C.P.x += 900; C.P.z += 0; C.P.y = C.S.world.cities[0].y + 40; });
  let lost = false;
  for (let i = 0; i < 50 && !lost; i++) { await p.waitForTimeout(2500); const s = await snap(); if (i % 4 === 0) log('  hiding', JSON.stringify(s)); if (s.wanted === 0) lost = true; }
  log('lost them:', lost, JSON.stringify(await snap()));

  // 3. the station
  const st = await ev(() => { const C = window.__combo, b = C.S.buildings.find(b => b.police); return { x: b.door.x + b.door.nx * 1.6, z: b.door.z + b.door.nz * 1.6, y: b.y0 + .1, yaw: Math.atan2(-b.door.nx, -b.door.nz) }; });
  await ev(s => { const C = window.__combo; C.P.x = s.x; C.P.z = s.z; C.P.y = s.y; C.P.vx = C.P.vz = 0; C.P.yaw = s.yaw; C.cam.yaw = s.yaw; }, st);
  await p.waitForTimeout(800); await p.keyboard.press('KeyE'); await p.waitForTimeout(1500);
  log('station:', JSON.stringify(await ev(() => ({ mode: window.__combo.S.mode, type: window.__combo.room.b?.type, people: window.__combo.room.people.length, cops: window.__combo.room.people.filter(q => q.cop).length }))));
  await p.screenshot({ path: process.env.SHOT || 'police_station.png' });
};
