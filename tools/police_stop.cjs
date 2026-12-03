// Play-test: sitting in a stolen car while wanted. Officers should walk up and arrest you.
module.exports = async (B) => {
  const { p, log } = B, ev = (f, a) => p.evaluate(f, a);
  await p.waitForTimeout(2500);
  await ev(async () => { const qm = await import('./src/quests.js'); qm.Q.main = 12; qm.Q.money = 500; });
  await ev(() => { const C = window.__combo, S = C.S; const c = S.vehicles.filter(v => v.kind === 'car' && v.st.body === 'car' && v.driver !== 'player' && v.style !== 'police').sort((a, b) => Math.hypot(a.x - C.P.x, a.z - C.P.z) - Math.hypot(b.x - C.P.x, b.z - C.P.z))[0]; if (c.ai) { c.ai.parked = true; c.driver = null; } C.enterVehicle(c); S.crime(60); });
  for (let i = 0; i < 60; i++) { await p.waitForTimeout(2500);
    const s = await ev(() => { const S = window.__combo.S; return { t: +S.t.toFixed(0), mode: S.mode, wanted: S.wanted, money: document.getElementById('money').innerText, toast: S.msg?.text || '' }; });
    log(JSON.stringify(s)); if (s.mode !== 'car') break; }
};
