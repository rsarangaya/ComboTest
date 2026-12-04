// Play-test: the story after Mesa Ridge (the lighthouse keeper, the condemned tower) and every side-job kind.
// Travel is covered by flight.cjs and sea.cjs, so here the player is teleported next to each goal and the real
// keys, mouse and dialog buttons do the rest.
module.exports = async (B) => {
  const { p, log } = B, ev = (f, a) => p.evaluate(f, a);
  await p.waitForTimeout(2500);
  const hud = () => ev(() => ({ mode: window.__combo.S.mode, quest: document.querySelector('#qbox b')?.textContent, goal: document.querySelector('#qbox .d')?.textContent, money: document.getElementById('money').innerText,
    prompt: document.getElementById('prompt').innerText, dlg: document.getElementById('dlg').style.display !== 'none' ? document.getElementById('dlg').innerText.replace(/\n/g, ' / ') : '', launcher: window.__combo.S.arms.launcher }));
  const tp = (x, z, yaw) => ev(([x, z, yaw]) => { const C = window.__combo; C.P.x = x; C.P.z = z; C.P.y = C.S.world.cities.find(c => x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1)?.y + .2 || C.P.y; C.P.vx = C.P.vz = 0; if (yaw !== undefined) { C.P.yaw = yaw; C.cam.yaw = yaw; } }, [x, z, yaw]);
  const dialog = async (label) => {                                   // read the dialog, click through it, return the lines
    const lines = [];
    for (let i = 0; i < 8; i++) {
      const s = await hud(); if (!s.dlg) break; lines.push(s.dlg);
      await p.keyboard.press(/1\s*\S/.test(s.dlg) && !/Continue/.test(s.dlg) ? 'Digit1' : 'KeyE');
      await p.waitForTimeout(400);
    }
    if (lines.length) log(`  ${label}: ${lines.length} dialog page(s): ${lines.map(l => l.slice(0, 110)).join(' || ')}`);
    return lines;
  };
  await ev(async () => { const qm = await import('./src/quests.js'); qm.Q.main = 9; qm.Q.money = 1000; });   // arrive at "The Keeper"
  let s = await hud(); log('START', JSON.stringify({ quest: s.quest, goal: s.goal, money: s.money }));

  // ── the lighthouse ──
  const lh = await ev(() => { const C = window.__combo, b = C.S.buildings.find(b => b.type === 'Lighthouse'); return { x: b.door.x + b.door.nx * 1.6, z: b.door.z + b.door.nz * 1.6, yaw: Math.atan2(-b.door.nx, -b.door.nz), name: b.name }; });
  await tp(lh.x, lh.z, lh.yaw); await p.waitForTimeout(700);
  s = await hud(); log('at the lighthouse door, prompt:', JSON.stringify(s.prompt));
  await p.keyboard.press('KeyE'); await p.waitForTimeout(1200);
  s = await hud(); log('after E:', JSON.stringify({ mode: s.mode, quest: s.quest }));
  // the keeper is a real person in the room: walk up and talk
  const kp = await ev(async () => { const C = window.__combo, { room } = await import('./src/interior.js'); const q = room.people.find(p => p.quest); if (!q) return null; C.P.x = q.x; C.P.z = q.z - 1.3; C.P.yaw = 0; C.cam.yaw = 0; return { name: q.name, quest: q.quest }; });
  log('person to talk to:', JSON.stringify(kp), 'goal:', JSON.stringify((await hud()).goal)); await p.waitForTimeout(500); log('prompt near them:', JSON.stringify((await hud()).prompt)); await p.keyboard.press('KeyE'); await p.waitForTimeout(600);
  await dialog('keeper'); await p.waitForTimeout(1200); s = await hud();
  log('keeper done:', JSON.stringify({ quest: s.quest, money: s.money, launcher: s.launcher }));
  await ev(async () => { const C = window.__combo, { room } = await import('./src/interior.js'); C.P.x = room.door.x; C.P.z = room.door.z + .8; }); await p.waitForTimeout(400);
  await p.keyboard.press('KeyE'); await p.waitForTimeout(800);   // out through the door
  log('left the lighthouse, mode', (await hud()).mode);

  // ── the condemned tower ──
  const tw = await ev(async () => { const qm = await import('./src/quests.js'), b = qm.Q.condemned, C = window.__combo; return b && { x: (b.x + b.x1) / 2, z: (b.z + b.z1) / 2, top: b.y0 + b.ny * 12 * 0 + (b.top - b.y0), y0: b.y0, city: b.city, nx: b.nx, nz: b.nz, ny: b.ny, name: b.name }; });
  log('tower:', JSON.stringify(tw));
  // find a street spot about 45 m away with a clear line to the tower's centre
  const spot = await ev(async () => { const C = window.__combo, qm = await import('./src/quests.js'), cityJs = await import('./src/city.js'), b = qm.Q.condemned; const cx = (b.x + b.x1) / 2, cz = (b.z + b.z1) / 2, cy = b.y0 + (b.top - b.y0) * .5;
    for (let a = 0; a < 6.28; a += .26) for (const r of [35, 45, 60]) { const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, y = C.S.world.cities[1].y + 1.6; const dx = cx - x, dy = cy - y, dz = cz - z, L = Math.hypot(dx, dy, dz);
      const t = cityJs.raycast(x, y, z, dx / L, dy / L, dz / L, L + 5, 1); if (Math.abs(t - L) < 8 && x > C.S.world.cities[1].x0 && x < C.S.world.cities[1].x1 && z > C.S.world.cities[1].z0 && z < C.S.world.cities[1].z1 && !cityJs.hitPoint(x, y, z, .5)) return { x, z, cx, cy, cz }; } return null; });
  log('firing spot:', JSON.stringify(spot));
  if (spot) {
    await tp(spot.x, spot.z); await p.keyboard.press('Digit2'); await p.waitForTimeout(300);
    log('equip launcher:', JSON.stringify(await ev(() => ({ weapon: window.__combo.P.weapon, toast: window.__combo.S.msg?.text }))));
    let rockets = 0, done = false;
    for (let i = 0; i < 60 && !done; i++) {
      await ev(async (sp) => { const C = window.__combo, qm = await import('./src/quests.js'), b = qm.Q.condemned; const y = C.P.y + 1.55, floor = (i => b.y0 + (b.top - b.y0) * (.15 + .1 * (i % 6)))(Math.floor(Math.random() * 6)); const dx = sp.cx - C.P.x, dz = sp.cz - C.P.z, dy = floor - y; C.P.yaw = Math.atan2(dx, dz); C.cam.yaw = C.P.yaw; C.cam.pitch = Math.atan2(dy, Math.hypot(dx, dz)); }, spot);
      await p.mouse.down(); await p.waitForTimeout(1400); await p.mouse.up(); rockets++;
      const st = await ev(async () => { const qm = await import('./src/quests.js'), cityJs = await import('./src/city.js'); return { dmg: +cityJs.damageOf(qm.Q.condemned).toFixed(2), quest: document.querySelector('#qbox b')?.textContent, hp: window.__combo.P.hp }; });
      if (i % 4 === 0 || st.quest !== 'Condemned') log(`  rocket ${rockets}: tower damage ${st.dmg}, quest "${st.quest}"`);
      if (st.quest !== 'Condemned') done = true;
    }
    await p.waitForTimeout(1500); s = await hud(); log('tower down, quest now:', JSON.stringify({ quest: s.quest, goal: s.goal }));
    // report to the clerk at the council office
    const co = await ev(async () => { const qm = await import('./src/quests.js'), C = window.__combo, t = qm.questTarget(); if (!t || !t.b) return null; C.enterBuilding(t.b); await new Promise(r => setTimeout(r, 800)); const { room } = await import('./src/interior.js'); const q = room.people.find(p => p.quest); if (!q) return { building: t.b.name, person: null }; C.P.x = q.x; C.P.z = q.z - 1.3; C.P.yaw = 0; C.cam.yaw = 0; return { building: t.b.name, person: q.name }; });
    log('council office:', JSON.stringify(co)); await p.waitForTimeout(500); await p.keyboard.press('KeyE'); await p.waitForTimeout(600); await dialog('council clerk'); await p.waitForTimeout(1200); s = await hud();
    await ev(async () => { const C = window.__combo, { room } = await import('./src/interior.js'); C.P.x = room.door.x; C.P.z = room.door.z + .8; }); await p.waitForTimeout(400); await p.keyboard.press('KeyE'); await p.waitForTimeout(900);   // back out to the street
    log('tower result:', JSON.stringify({ rockets, quest: s.quest, money: s.money, damagedBuildings: await ev(() => window.__combo.S.buildings.filter(b => b.vox).length) }));
  }

  // ── side jobs: one of each kind ──
  const kinds = {};
  for (let round = 0; round < 12 && Object.keys(kinds).length < 4; round++) {
    const g = await ev(async () => { const qm = await import('./src/quests.js'), C = window.__combo; const Q = qm.Q; const gs = Q.givers.filter(g => g.offer && !g.taken); return gs.map((g, i) => ({ i, kind: g.offer.kind, name: g.name })); });
    const want = g.find(x => !kinds[x.kind]); if (!want) { await ev(async () => { const qm = await import('./src/quests.js'); for (const g of qm.Q.givers) g.offer = null; }); await p.waitForTimeout(500); continue; }
    kinds[want.kind] = 1;
    log(`JOB ${want.kind} from ${want.name}`);
    await ev(async (i) => { const qm = await import('./src/quests.js'), C = window.__combo; const g = qm.Q.givers.filter(g => g.offer && !g.taken)[i]; C.P.x = g.x + 1.4; C.P.z = g.z; C.P.y = g.y; C.P.yaw = Math.atan2(g.x - C.P.x, g.z - C.P.z); C.cam.yaw = C.P.yaw; window.__g = g; }, want.i);
    await p.waitForTimeout(600); s = await hud(); log('  prompt:', JSON.stringify(s.prompt));
    await p.keyboard.press('KeyE'); await p.waitForTimeout(500);
    s = await hud(); log('  offer:', s.dlg.slice(0, 200));
    for (let k = 0; k < 4; k++) {                                    // the offer is two pages: the ask (E), then the pay with 1 Accept / 2 Not now
      const t = (await hud()).dlg; if (!t) break;
      if (/1\s*Accept/.test(t)) { await p.keyboard.press('Digit1'); await p.waitForTimeout(400); break; }
      await p.keyboard.press('KeyE'); await p.waitForTimeout(400);
    }
    await p.waitForTimeout(300);
    const job = await ev(async () => { const qm = await import('./src/quests.js'), j = qm.Q.job; return j && { kind: j.kind, title: j.title, pay: j.pay, secs: j.secs }; }); log('  taken:', JSON.stringify(job));
    if (!job) continue;
    const before = (await hud()).money;
    // fulfil it
    if (want.kind === 'courier') await ev(async () => { const qm = await import('./src/quests.js'), C = window.__combo, b = qm.Q.job.b; C.P.x = b.door.x + b.door.nx * 1.6; C.P.z = b.door.z + b.door.nz * 1.6; C.P.y = b.y0 + .1; C.P.yaw = Math.atan2(-b.door.nx, -b.door.nz); C.cam.yaw = C.P.yaw; });
    if (want.kind === 'courier') { await p.waitForTimeout(500); log('  at the door, prompt:', JSON.stringify((await hud()).prompt)); await p.keyboard.press('KeyE'); await p.waitForTimeout(900); }
    if (want.kind === 'run') await ev(async () => { const qm = await import('./src/quests.js'), C = window.__combo, d = qm.Q.job.d; C.P.x = d.x; C.P.z = d.z; C.P.y = C.S.world.cities[0].y + .2; });
    if (want.kind === 'taxi') {
      await ev(async () => { const qm = await import('./src/quests.js'), C = window.__combo, j = qm.Q.job; const c = C.S.vehicles.filter(v => v.kind === 'car' && v.st.body === 'car' && v.driver !== 'player').sort((a, b) => Math.hypot(a.x - C.P.x, a.z - C.P.z) - Math.hypot(b.x - C.P.x, b.z - C.P.z))[0]; if (c.ai) { c.ai.parked = true; c.driver = null; } C.enterVehicle(c); });
      await p.waitForTimeout(600); log('  in the car, mode', (await hud()).mode);
      await ev(async () => { const qm = await import('./src/quests.js'), C = window.__combo, d = qm.Q.job.d, v = C.S.vehicle; v.x = d.x; v.z = d.z; v.vx = v.vz = 0; });
    }
    if (want.kind === 'demo') {
      await ev(async () => { const qm = await import('./src/quests.js'), cityJs = await import('./src/city.js'), C = window.__combo, b = qm.Q.job.b; C.P.weapon = 'launcher'; for (let i = 0; i < 40; i++) cityJs.carve(b.x + (b.x1 - b.x) * Math.random(), b.y0 + (b.top - b.y0) * Math.random(), b.z + (b.z1 - b.z) * Math.random(), 4, 5); });
    }
    for (let i = 0; i < 20; i++) { await p.waitForTimeout(500); s = await hud(); if (s.dlg) { await dialog('  twist'); } const j = await ev(async () => (await import('./src/quests.js')).Q.job); if (!j) break; }
    if ((await hud()).mode === 'inside') { await p.keyboard.press('KeyE'); await p.waitForTimeout(900); }          // out through the door again
    s = await hud(); const left = await ev(async () => !!(await import('./src/quests.js')).Q.job);
    log('  result:', JSON.stringify({ moneyBefore: before, moneyAfter: s.money, jobLeft: left, mode: s.mode }));
    if (left) { log('  ! job NOT completed; clearing it'); await ev(async () => { const qm = await import('./src/quests.js'); qm.Q.job.giver.taken = false; qm.Q.job = null; }); }
    if (s.mode === 'car') { await ev(() => window.__combo.exitVehicle()); await p.waitForTimeout(500); }
  }
  log('kinds played:', Object.keys(kinds).join(', '));
};
