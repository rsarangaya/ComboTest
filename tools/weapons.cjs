// Play-test: the witness rule, buying weapons at the gun shop, firing a pistol at a civilian, and swinging the bat.
module.exports = async (B) => {
  const { p, log } = B, ev = (f, a) => p.evaluate(f, a);
  await p.waitForTimeout(2500);
  const hud = () => ev(() => ({ mode: window.__combo.S.mode, money: document.getElementById('money').innerText, wanted: window.__combo.S.wanted, heat: Math.round(window.__combo.S.heat), arms: JSON.stringify(window.__combo.S.arms), weapon: window.__combo.P.weapon,
    prompt: document.getElementById('prompt').innerText, dlg: document.getElementById('dlg').style.display !== 'none' ? document.getElementById('dlg').innerText.replace(/\n/g, ' / ') : '', toast: window.__combo.S.msg?.text || '' }));
  await ev(async () => { const qm = await import('./src/quests.js'); qm.Q.main = 12; qm.Q.money = 3000; window.__combo.env.dayOff += 12 - window.__combo.env.hour; });

  // 1. no witness, no crime: the open countryside, then the street
  await ev(() => { const C = window.__combo, w = C.S.world; C.__home = [C.P.x, C.P.y, C.P.z]; C.P.x = w.cities[0].x1 + 400; C.P.z = w.cities[0].z0 - 400; C.P.y = 80; });
  await p.waitForTimeout(1500);
  await ev(() => window.__combo.S.crime(60));
  log('crime with nobody around:', JSON.stringify({ wanted: (await hud()).wanted, heat: (await hud()).heat }));
  await ev(() => { const C = window.__combo; [C.P.x, C.P.y, C.P.z] = C.__home; });
  await p.waitForTimeout(6000);
  log('witnesses here:', JSON.stringify(await ev(async () => { const lf = await import('./src/life.js'), C = window.__combo; return { n: lf.witnessCount(C.P.x, C.P.y + 1.4, C.P.z, 34, null), stats: lf.lifeStats() }; })));
  await ev(() => window.__combo.S.crime(60));
  log('crime on a busy street:', JSON.stringify({ wanted: (await hud()).wanted, heat: (await hud()).heat }));
  await ev(() => window.__combo.S.setHeat(0)); await p.waitForTimeout(500);

  // 2. the gun shop
  const shop = await ev(() => { const C = window.__combo, b = C.S.buildings.find(b => b.type === 'Gun Shop'); return b && { name: b.name, x: b.door.x + b.door.nx * 1.6, z: b.door.z + b.door.nz * 1.6, y: b.y0 + .1, yaw: Math.atan2(-b.door.nx, -b.door.nz) }; });
  log('shop:', JSON.stringify(shop));
  await ev(s => { const C = window.__combo; C.P.x = s.x; C.P.z = s.z; C.P.y = s.y; C.P.vx = C.P.vz = 0; C.P.yaw = s.yaw; C.cam.yaw = s.yaw; }, shop);
  await p.waitForTimeout(800); await p.keyboard.press('KeyE'); await p.waitForTimeout(1500);
  log('inside:', JSON.stringify(await ev(() => ({ mode: window.__combo.S.mode, type: window.__combo.room.b?.type, shop: window.__combo.room.shop, W: window.__combo.room.W }))));
  await ev(() => { const C = window.__combo, r = C.room; C.P.x = r.shop.x; C.P.z = r.shop.z; });
  await p.waitForTimeout(600); log('prompt:', (await hud()).prompt);
  await p.keyboard.press('KeyE'); await p.waitForTimeout(600);
  for (let i = 0; i < 6; i++) {
    const t = (await hud()).dlg; if (!t) break;
    if (i < 5) log('  shop:', t.slice(0, 260));
    const want = i === 0 ? /Baseball/ : i === 1 ? /Pistol \(/ : i === 2 ? /Shotgun \(/ : i === 3 ? /SMG \(/ : i === 4 ? /Pistol ammo/ : /Leave/;
    const m = t.split(/\s*\/\s*/).map(s => s.trim()).filter(Boolean); const idx = m.findIndex(s => want.test(s) && /\$\d+/.test(s) || /Leave/.test(s) && want.test('Leave'));
    const opts = t.match(/\d+[^\d$]*·? ?\$?\d*/g);
    // options are listed after the first line: "1 / Baseball bat · $70 / 2 / ..."; find the digit that precedes the wanted label
    const flat = t.replace(/\s*\/\s*/g, '|').split('|').map(s => s.trim()).filter(Boolean); let digit = null;
    for (let k = 1; k < flat.length; k++) if (/^\d$/.test(flat[k - 1]) && want.test(flat[k])) { digit = flat[k - 1]; break; }
    if (!digit) { const mm = t.match(new RegExp('(\\d)\\s*[^\\d]*' + want.source)); digit = mm && mm[1]; }
    if (!digit) { log('  could not find option for', want); break; }
    await p.keyboard.press('Digit' + digit); await p.waitForTimeout(500);
  }
  const h = await hud(); log('after shopping:', JSON.stringify({ money: h.money, arms: h.arms, weapon: h.weapon, dlg: h.dlg.slice(0, 60) }));
  await ev(() => { const C = window.__combo; const r = C.room; C.P.x = r.door.x; C.P.z = r.door.z; });
  await p.waitForTimeout(500); await p.keyboard.press('KeyE'); await p.waitForTimeout(1200);
  log('left the shop, mode', (await hud()).mode);

  // 3. fire at a civilian
  await p.waitForTimeout(4000);
  let tgt = null;
  for (let tries = 0; tries < 12 && !tgt; tries++) {
    tgt = await ev(async () => { const C = window.__combo, lf = await import('./src/life.js'); C.P.weapon = 'pistol'; const ox = C.P.x, oy = C.P.y + 1.3, oz = C.P.z;
    for (let a = 0; a < 6.28; a += .05) { const dx = Math.sin(a), dz = Math.cos(a), r = lf.rayCiv(ox, oy, oz, dx, 0, dz, 40); if (r && r.t > 4 && r.t < 45 && !C.S.vehicles.some(v => { const rx = v.x - ox, ry = v.y + 1 - oy, rz = v.z - oz, tt = rx * dx + ry * 0 + rz * dz; return tt > 0 && tt < r.t + 2 && rx * rx + ry * ry + rz * rz - tt * tt < v.radius * v.radius; })) { window.__tv = r.v; return { a, t: r.t }; } } return null; });
    if (!tgt) await p.waitForTimeout(2500);
  }
  log('target:', JSON.stringify(tgt));
  if (tgt) {
    for (let k = 0; k < 6; k++) {                                       // put the crosshair on them: the camera sits over the shoulder, so re-aim from where it is
      await ev(() => { const C = window.__combo, v = window.__tv; v.state = 1; v.t = 99; const a = Math.atan2(v.x - C.cam.x, v.z - C.cam.z); C.P.yaw = a; C.cam.yaw = a; C.cam.pitch = Math.atan2(v.y + 1.1 - C.cam.y, Math.hypot(v.x - C.cam.x, v.z - C.cam.z)); });
      await p.waitForTimeout(250);
    }
    await ev(() => { window.__tv.state = 1; window.__tv.t = 99; window.__tv.pose = 0; });
    const before = await ev(() => window.__combo.S.arms.ammo_pistol);
    for (let i = 0; i < 3; i++) { await p.mouse.down(); await p.waitForTimeout(150); await p.mouse.up(); await p.waitForTimeout(500); }
    const after = await ev(() => window.__combo.S.arms.ammo_pistol), hh = await hud();
    log('target civ now: hp', await ev(() => window.__tv.hp), 'state', await ev(() => window.__tv.state));
    log('pistol ammo', before, '->', after, JSON.stringify({ wanted: hh.wanted, heat: hh.heat, toast: hh.toast }));
  }
  // 4. the bat
  await ev(() => { window.__combo.P.weapon = 'bat'; });
  await p.mouse.down(); await p.waitForTimeout(100); await p.mouse.up(); await p.waitForTimeout(600);
  log('bat swing ok, weapon', (await hud()).weapon);
  await p.screenshot({ path: process.env.SHOT || 'weapons.png' });
};
