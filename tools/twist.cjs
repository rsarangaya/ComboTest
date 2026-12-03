// Play-test: a courier job whose parcel is ticking, and each of its three choices (the twist is random in play, so it is forced here).
module.exports = async (B) => {
  const { p, log } = B, ev = (f, a) => p.evaluate(f, a);
  const hud = () => ev(() => ({ mode: window.__combo.S.mode, money: document.getElementById('money').innerText, dlg: document.getElementById('dlg').style.display !== 'none' ? document.getElementById('dlg').innerText.replace(/\n/g, ' / ') : '', toast: window.__combo.S.msg?.text || '' }));
  await p.waitForTimeout(2500);
  for (const [choice, label] of [[1, 'Deliver it anyway'], [2, 'Open it'], [3, 'Throw it in the sea']]) {
    await ev(async () => {
      const qm = await import('./src/quests.js'), C = window.__combo; qm.Q.main = 12; qm.Q.job = null;
      const g = qm.Q.givers[0], b = C.S.buildings.find(b => b.door && b.city === g.city && b.type !== 'Terminal' && !b.condemned && !b.vox);
      g.taken = false; g.offer = { kind: 'courier', title: 'Parcel for ' + b.name, b, pay: 100, secs: 200, ask: '"Please deliver this."',
        twist: { text: 'The parcel is ticking softly. The note on it says DO NOT OPEN.', opts: [['Deliver it anyway', 1, -2], ['Open it', .5, 3, 'Inside: an alarm clock and a very rude birthday card.'], ['Throw it in the sea', 0, -6, 'Somebody will be very upset about this.']] } };
      qm.Q.rep[g.city] = 0; window.__g = g; C.P.x = g.x + 1.4; C.P.z = g.z; C.P.y = g.y; C.P.yaw = Math.atan2(g.x - C.P.x, g.z - C.P.z); C.cam.yaw = C.P.yaw;
    });
    await p.waitForTimeout(600);
    await p.keyboard.press('KeyE'); await p.waitForTimeout(500);
    for (let k = 0; k < 4; k++) { const t = (await hud()).dlg; if (!t) break; if (/1\s*Accept/.test(t)) { await p.keyboard.press('Digit1'); await p.waitForTimeout(400); break; } await p.keyboard.press('KeyE'); await p.waitForTimeout(400); }
    const before = (await hud()).money, rep0 = await ev(async () => (await import('./src/quests.js')).Q.rep[window.__g.city]);
    await ev(async () => { const qm = await import('./src/quests.js'), C = window.__combo, b = qm.Q.job.b; C.P.x = b.door.x + b.door.nx * 1.6; C.P.z = b.door.z + b.door.nz * 1.6; C.P.y = b.y0 + .1; C.P.yaw = Math.atan2(-b.door.nx, -b.door.nz); C.cam.yaw = C.P.yaw; });
    await p.waitForTimeout(500); await p.keyboard.press('KeyE'); await p.waitForTimeout(1000);
    const t = (await hud()).dlg; log(`choice ${choice} (${label}): dialog = ${t.slice(0, 160)}`);
    await p.keyboard.press('Digit' + choice); await p.waitForTimeout(1800);
    const h = await hud(), rep1 = await ev(async () => (await import('./src/quests.js')).Q.rep[window.__g.city]);
    log(`  money ${before} -> ${h.money}, standing ${rep0} -> ${rep1}, toast "${h.toast.slice(0, 80)}"`);
    if (h.mode === 'inside') { await p.keyboard.press('KeyE'); await p.waitForTimeout(900); }
  }
};
