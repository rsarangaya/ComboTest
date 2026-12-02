// Play-test: sail a boat from Port Calder to Mesa Ridge, then ride the ferry back.
// The helmsman runs inside the page once per frame and works the real key set (see flight.cjs for why).
module.exports = async (B) => {
  const { p, log } = B, ev = (f, a) => p.evaluate(f, a);
  await p.waitForTimeout(2500);
  const info = await ev(() => {
    const C = window.__combo, W = C.S.world, piers = W.piers;
    const home = piers.findIndex(q => q[3] === 0), mesa = piers.findIndex(q => q[3] === 1);
    const ferry = C.S.vehicles.find(v => v.ai && v.ai.kind === 'ferry');
    // the boat nearest to the first pier of the home city
    const bo = C.S.vehicles.filter(v => v.kind === 'boat' && v.driver === null && (v.type === 'speed' || v.type === 'fishing') && !v.ai).sort((a, b) => Math.hypot(a.x - W.cities[0].cx, a.z - W.cities[0].cz) - Math.hypot(b.x - W.cities[0].cx, b.z - W.cities[0].cz))[0];
    return { piers: piers.length, home: piers[home], mesa: piers[mesa], boat: bo && { x: bo.x, z: bo.z, type: bo.type }, ferryD: ferry.ai.D, ferryA: ferry.ai.A, mesaCity: [W.cities[1].cx, W.cities[1].cz] };
  });
  log('setup', JSON.stringify(info));
  if (!info.boat) { log('! no boat found'); return; }

  // ── 1. board the boat on foot with the real F key ──
  await ev(() => { const C = window.__combo, q = window.__combo.S.vehicles.filter(v => v.kind === 'boat' && v.driver === null && !v.ai).sort((a, b) => Math.hypot(a.x - C.S.world.cities[0].cx, a.z - C.S.world.cities[0].cz) - Math.hypot(b.x - C.S.world.cities[0].cx, b.z - C.S.world.cities[0].cz))[0]; window.__boat = q; C.P.x = q.x + 2.5; C.P.z = q.z; C.P.y = q.y + 1; C.P.vx = C.P.vz = 0; });
  await p.waitForTimeout(600);
  const prompt = await ev(() => document.getElementById('prompt').innerText);
  log('prompt next to the boat:', JSON.stringify(prompt));
  await p.keyboard.press('KeyF'); await p.waitForTimeout(500);
  log('mode after F:', await ev(() => window.__combo.S.mode));

  // ── 2. helmsman ──
  await ev(() => {
    const C = window.__combo, keys = C.keys, wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), set = (c, on) => on ? keys.add(c) : keys.delete(c);
    const ap = window.__ap = { log: [], done: false, steps: [], k: 0, hits: 0 };
    let last = -9, hp0 = null, tPrev = C.S.t;
    const tick = () => {
      if (ap.done) { for (const c of ['KeyW', 'KeyS', 'KeyA', 'KeyD']) set(c, false); return; }
      requestAnimationFrame(tick);
      const b = C.S.vehicle; if (!b || b.kind !== 'boat' || C.S.t === tPrev) return; tPrev = C.S.t;
      if (hp0 === null) hp0 = b.hp; if (b.hp < hp0 - .5) { ap.log.push(`damage ${(hp0 - b.hp).toFixed(0)} (${b.lastHurt}) at ${b.x.toFixed(0)},${b.z.toFixed(0)}`); hp0 = b.hp; ap.hits++; }
      const s = ap.steps[ap.k]; if (!s) { ap.done = true; ap.result = 'arrived'; return; }
      const d = Math.hypot(s[0] - b.x, s[1] - b.z), err = wrap(b.yaw - Math.atan2(s[0] - b.x, s[1] - b.z));
      if (C.S.t - last > 5) { last = C.S.t; ap.log.push(`[t=${C.S.t.toFixed(0)}] wp ${ap.k + 1}/${ap.steps.length} ${d.toFixed(0)} m, ${b.v.toFixed(1)} m/s, at ${b.x.toFixed(0)},${b.z.toFixed(0)}`); }
      if (d < s[2]) { ap.log.push(`waypoint ${ap.k + 1} reached`); ap.k++; return; }
      set('KeyD', err > .08); set('KeyA', err < -.08);
      const want = Math.abs(err) > .8 ? 2 : Math.min(s[3], Math.max(2.5, d * .15));
      set('KeyW', b.v < want); set('KeyS', b.v > want + 2.5);
      if (b.wrecked) { ap.log.push('boat wrecked: ' + b.lastHurt); ap.done = true; ap.result = 'wrecked'; }
    };
    window.__startHelm = steps => { ap.steps = steps; ap.k = 0; ap.done = false; ap.result = null; requestAnimationFrame(tick); };
  });
  const run = async (steps, label) => {
    await ev(steps => window.__startHelm(steps), steps);
    let n = 0;
    for (let i = 0; i < 700; i++) {
      await p.waitForTimeout(2000);
      const r = await ev(() => { const a = window.__ap, o = { log: a.log.splice(0), done: a.done, result: a.result }; return o; });
      for (const l of r.log) log('  ' + l);
      if (r.done) { log(label, '->', r.result); return r.result; }
    }
    log(label, '-> timed out'); return 'timeout';
  };
  // sail out from the pier, through the strait to Mesa Ridge's approach, then in to its pier
  const A = info.ferryA, D = info.ferryD;
  const res = await run([[A[0][0], A[0][1], 40, 14], [A[1][0], A[1][1], 40, 14], [D[1][0], D[1][1], 12, 4]], 'sail to Mesa Ridge');
  const st = await ev(() => { const C = window.__combo, b = C.S.vehicle; return { mode: C.S.mode, x: b && b.x, z: b && b.z, hp: b && b.hp, quest: document.querySelector('#qbox b')?.textContent }; });
  log('after sailing:', JSON.stringify(st));
  if (res !== 'arrived') return;
  await p.keyboard.press('KeyF'); await p.waitForTimeout(800);
  const out = await ev(() => { const C = window.__combo; return { mode: C.S.mode, x: C.P.x, z: C.P.z, y: C.P.y, deck: !!C.P.deck }; });
  log('after leaving the boat:', JSON.stringify(out));

  // ── 3. the ferry: walk on at the Mesa pier when it docks there, ride to Port Calder ──
  const ferry = () => ev(() => { const f = window.__combo.S.vehicles.find(v => v.ai && v.ai.kind === 'ferry'); return { state: f.ai.state, leg: f.ai.leg, t: +f.ai.t.toFixed(0), x: +f.x.toFixed(0), z: +f.z.toFixed(0) }; });
  for (let i = 0; i < 400; i++) { const f = await ferry(); if (f.state === 'dock' && f.leg === 1) break; if (i % 10 === 0) log('  waiting for the ferry at Mesa:', JSON.stringify(f)); await p.waitForTimeout(2000); }
  log('ferry docked at Mesa:', JSON.stringify(await ferry()));
  await ev(() => { const C = window.__combo, f = C.S.vehicles.find(v => v.ai && v.ai.kind === 'ferry'); const D = f.ai.D[1]; C.P.x = D[0] + (D[0] > C.S.world.cities[1].cx ? 14 : -14); C.P.z = D[1]; C.P.y = 1.6; C.P.vx = C.P.vz = 0; window.__f = f; });
  // walk toward the deck centre with W, looking at it
  const walkTo = async (tx, tz, secs) => {
    await p.keyboard.down('KeyW');
    for (let i = 0; i < secs * 4; i++) {
      const s = await ev(([tx, tz]) => { const C = window.__combo; const want = Math.atan2(tx - C.P.x, tz - C.P.z), err = Math.atan2(Math.sin(C.cam.yaw - want), Math.cos(C.cam.yaw - want)); window.dispatchEvent(new MouseEvent('mousemove', { movementX: err / .0023, movementY: 0 })); return { d: Math.hypot(tx - C.P.x, tz - C.P.z), deck: C.P.deck && C.P.deck.type }; }, [tx, tz]);
      if (s.d < 2) break; await p.waitForTimeout(250);
    }
    await p.keyboard.up('KeyW');
  };
  const f0 = await ferry(); await walkTo(f0.x, f0.z, 12);
  const onDeck = await ev(() => { const C = window.__combo; return { deck: C.P.deck && C.P.deck.type, prompt: document.getElementById('prompt').innerText }; });
  log('on the deck?', JSON.stringify(onDeck));
  const x0 = await ev(() => ({ x: window.__combo.P.x, z: window.__combo.P.z }));
  for (let i = 0; i < 600; i++) { const f = await ferry(); if (f.state === 'dock' && f.leg === 0 && f.t < 22) break; if (i % 10 === 0) { const q = await ev(() => ({ x: +window.__combo.P.x.toFixed(0), z: +window.__combo.P.z.toFixed(0), deck: window.__combo.P.deck && window.__combo.P.deck.type })); log('  crossing:', JSON.stringify(f), 'player', JSON.stringify(q)); } await p.waitForTimeout(2000); }
  const x1 = await ev(() => ({ x: window.__combo.P.x, z: window.__combo.P.z, deck: window.__combo.P.deck && window.__combo.P.deck.type }));
  log('rode', Math.hypot(x1.x - x0.x, x1.z - x0.z).toFixed(0), 'm on the ferry; still on deck:', JSON.stringify(x1.deck));
  // step off toward Port Calder
  const home = await ev(() => { const C = window.__combo; return { x: C.S.world.cities[0].cx, z: C.S.world.cities[0].cz }; });
  const pier = info.piers ? null : null;
  await walkTo(f0.x - 25, 336.5, 14);                   // north onto the pier beside the dock (the ferry berths 8.5 m off it), then west along it to the shore
  await walkTo(home.x, 336.5, 45);
  log('after walking off:', JSON.stringify(await ev(() => { const C = window.__combo; return { mode: C.S.mode, x: +C.P.x.toFixed(0), z: +C.P.z.toFixed(0), deck: C.P.deck && C.P.deck.type, y: +C.P.y.toFixed(1), water: C.P.y < -.5 }; })));
};
