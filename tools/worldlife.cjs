// Play-test: shop opening hours (closed at night, open by day, exempt for a job drop-off) and people reacting to rain.
module.exports = async (B) => {
  const { p, log } = B, ev = (f, a) => p.evaluate(f, a);
  await p.waitForTimeout(2500);
  await ev(() => window.addEventListener('error', e => { window.__err = (window.__err || '') + (e.error && e.error.stack || e.message) + '\n'; }));
  await ev(async () => { const qm = await import('./src/quests.js'); qm.Q.main = 12; });
  const setHour = h => ev(h => { const C = window.__combo; C.env.dayOff += h - C.env.hour; }, h);
  const goShop = type => ev(t => { const C = window.__combo, b = C.S.buildings.find(b => b.type === t && b.door); C.P.x = b.door.x + b.door.nx * 1.6; C.P.z = b.door.z + b.door.nz * 1.6; C.P.y = b.y0 + .1; C.P.vx = C.P.vz = 0; C.__b = b; return b.name; }, type);
  const state = () => ev(() => ({ mode: window.__combo.S.mode, prompt: document.getElementById('prompt').innerText, toast: window.__combo.S.msg?.text || '', hour: +window.__combo.env.hour.toFixed(1) }));
  for (const [h, type] of [[3, 'Shop'], [12, 'Shop'], [3, 'Diner'], [12, 'Bank'], [20, 'Bank'], [3, 'Café']]) {
    const name = await goShop(type); if (!name) { log('no building of type', type); continue; }
    await setHour(h); await p.waitForTimeout(700);
    const a = await state(); await p.keyboard.press('KeyE'); await p.waitForTimeout(900);
    const b = await state(); log(type, 'at', h, '->', JSON.stringify({ prompt: a.prompt.slice(0, 60), mode: b.mode, toast: b.toast.slice(0, 50) }));
    if (b.mode === 'inside') { await ev(() => window.__combo.leaveBuilding()); await p.waitForTimeout(500); }
  }
  // a courier job whose parcel goes to a closed shop must still let you in
  await setHour(3); const nm = await goShop('Bank');
  await ev(async () => { const qm = await import('./src/quests.js'); qm.Q.job = { kind: 'courier', title: 't', b: window.__combo.__b, secs: 999, pay: 1, giver: qm.Q.givers[0] }; });
  await p.waitForTimeout(500); await p.keyboard.press('KeyE'); await p.waitForTimeout(900);
  log('bank at 3 with its parcel ->', (await state()).mode);
  await ev(async () => { const qm = await import('./src/quests.js'); qm.Q.job = null; if (window.__combo.S.mode === 'inside') window.__combo.leaveBuilding(); });
  // rain: walkers without an umbrella speed up and bench sitters leave
  await setHour(12); await ev(() => { const C = window.__combo; C.env.force = 'storm'; });
  await p.waitForTimeout(8000);
  log('rain', JSON.stringify(await ev(async () => { const C = window.__combo, lf = await import('./src/life.js'); return { wet: +C.S.wet.toFixed(2), kind: C.env.kind, stats: lf.lifeStats() }; })));
  log('errors:', (await ev(() => window.__err || 'none')).slice(0, 600));
};
