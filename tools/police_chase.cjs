// Play-test: a getaway in a stolen car. Cops should follow at speed, and stopping lets them arrest you.
module.exports = async (B) => {
  const { p, log } = B, ev = (f, a) => p.evaluate(f, a);
  await p.waitForTimeout(2500);
  await ev(async () => { const qm = await import('./src/quests.js'); qm.Q.main = 12; qm.Q.money = 500; });
  await ev(() => { const C = window.__combo, S = C.S; const c = S.vehicles.filter(v => v.kind === 'car' && v.st.body === 'car' && v.driver !== 'player' && v.style !== 'police').sort((a, b) => Math.hypot(a.x - C.P.x, a.z - C.P.z) - Math.hypot(b.x - C.P.x, b.z - C.P.z))[0]; if (c.ai) { c.ai.parked = true; c.driver = null; } C.enterVehicle(c); S.crime(80); });
  await p.waitForTimeout(500);
  const snap = () => ev(() => { const C = window.__combo, S = C.S, v = S.vehicle; const cops = S.vehicles.filter(c => c.ai && c.style === 'police' && c.ai.chase && !c.gone);
    return { t: +S.t.toFixed(0), mode: S.mode, wanted: S.wanted, heat: +S.heat.toFixed(0), sp: v ? Math.round(v.speed * 3.6) : 0, cops: cops.length, near: cops.length ? Math.round(Math.min(...cops.map(c => Math.hypot(c.x - (v || C.P).x, c.z - (v || C.P).z)))) : -1, nearSp: cops.length ? Math.round(Math.max(...cops.map(c => c.speed)) * 3.6) : 0, out: cops.filter(c => c.ai.copOut).length, money: document.getElementById('money').innerText, toast: S.msg?.text || '' }; });
  // drive: keep W held and steer toward the open road by hand-off to a tiny in-page pilot that follows the road graph
  await ev(() => { const C = window.__combo; C.keys.add('KeyW'); window.__pilot = setInterval(() => { const v = C.S.vehicle; if (!v) return; const w = C.S.world, N = w.roadNodes; let bi = -1, bd = 1e9;
    for (let i = 0; i < N.length / 3; i++) { const d = Math.hypot(N[i * 3] - v.x - Math.sin(v.yaw) * 25, N[i * 3 + 2] - v.z - Math.cos(v.yaw) * 25); if (d < bd) { bd = d; bi = i; } }
    const want = Math.atan2(N[bi * 3] - v.x, N[bi * 3 + 2] - v.z); let e = Math.atan2(Math.sin(v.yaw - want), Math.cos(v.yaw - want));
    C.keys.delete('KeyA'); C.keys.delete('KeyD'); if (e > .06) C.keys.add('KeyD'); else if (e < -.06) C.keys.add('KeyA'); }, 50); });
  for (let i = 0; i < 14; i++) { await p.waitForTimeout(2500); log('  drive', JSON.stringify(await snap())); }
  await ev(() => { const C = window.__combo; clearInterval(window.__pilot); C.keys.delete('KeyW'); C.keys.delete('KeyA'); C.keys.delete('KeyD'); C.keys.add('Space'); });
  let busted = false;
  for (let i = 0; i < 24 && !busted; i++) { await p.waitForTimeout(2500); const s = await snap(); log('  stopped', JSON.stringify(s)); if (s.mode === 'foot' && /Busted/.test(s.toast)) busted = true; }
  log('busted in car:', busted);
};
