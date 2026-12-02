// shared player skills
module.exports = (B) => {
  const { p, st, lookAt, log, wrap } = B;
  const seen = new Set();
  const watch = s => {                                    // log anything new the game tells the player
    for (const m of [s.toast, s.prompt, s.dlg]) if (m && !seen.has(m)) { seen.add(m); log(`   [t=${s.t.toFixed(0)}s] "${m.replace(/\n/g, ' / ')}"`); }
  };
  async function walkTo(tx, tz, { near = 2.2, run = true, max = 90, until, follow = false } = {}) {
    await p.keyboard.down('KeyW'); if (run) await p.keyboard.down('ShiftLeft');
    let s = await st(), best = 1e9, stuckT = 0, t0 = s.t, detours = 0;
    while (true) {
      s = await st(); watch(s);
      if (follow && s.tx !== undefined) { tx = s.tx; tz = s.tz; }
      const d = Math.hypot(tx - s.x, tz - s.z);
      if (d < near || (until && until(s))) break;
      if (s.t - t0 > max) { log('   ! gave up walking after', max, 's, still', d.toFixed(0), 'm away'); break; }
      if (d < best - .5) { best = d; stuckT = s.t; }
      if (s.t - stuckT > 2.5) {                           // blocked: side-step around it
        detours++; await lookAt({ ...s }, s.x + Math.cos(s.camYaw) * 10 * (detours % 2 ? 1 : -1), s.z - Math.sin(s.camYaw) * 10 * (detours % 2 ? 1 : -1));
        await p.keyboard.press('Space'); await p.waitForTimeout(1300); stuckT = (await st()).t; best = 1e9; continue;
      }
      await lookAt(s, tx, tz); await p.waitForTimeout(200);
    }
    await p.keyboard.up('KeyW'); await p.keyboard.up('ShiftLeft');
    log(`   walked in ${(s.t - t0).toFixed(1)}s, ${detours} detours`);
    return s;
  }
  async function drive(target, { near = 30, max = 150, speed = 30, plane = false } = {}) {
    let s = await st(), t0 = s.t, slowT = s.t, maxSp = 0, keys = new Set(), stucks = 0, lastLog = s.t, hp = s.hp;
    const set = async (k, on) => { if (on && !keys.has(k)) { keys.add(k); await p.keyboard.down(k); } if (!on && keys.has(k)) { keys.delete(k); await p.keyboard.up(k); } };
    while (true) {
      s = await st(); watch(s);
      if (s.hp < hp - .5) { log(`   ! damage ${(hp - s.hp).toFixed(0)} (${s.hurt}) at ${s.x.toFixed(0)},${s.z.toFixed(0)}, hp ${s.hp.toFixed(0)}`); } hp = s.hp;
      let [tx, tz] = target(s) || [s.tx, s.tz];
      const r = await p.evaluate(() => window.__combo.route());
      if (r && r.length > 4) {                 // follow the GPS line: aim at a point a little way along it
        let best = 0, bd = 1e18; for (let i = 2; i < r.length; i += 2) { const dd = (r[i] - s.x) ** 2 + (r[i + 1] - s.z) ** 2; if (dd < bd) { bd = dd; best = i; } }
        let ahead = 10 + s.speed * .7, i = best; while (i + 2 < r.length && Math.hypot(r[i] - s.x, r[i + 1] - s.z) < ahead) i += 2;
        tx = r[i]; tz = r[i + 1];
      }
      const d = Math.hypot(s.tx - s.x, s.tz - s.z);
      if (d < near || s.mode === 'foot' || s.mode === 'swim') break;
      if (s.t - t0 > max) { log('   ! gave up driving after', max, 's,', d.toFixed(0), 'm away'); break; }
      const err = wrap(s.yaw - Math.atan2(tx - s.x, tz - s.z));
      maxSp = Math.max(maxSp, s.speed);
      if (s.speed > 3) slowT = s.t;
      if (s.t - slowT > 3) {                               // stuck: back up and turn
        stucks++; log(`   ! stuck at ${s.x.toFixed(0)},${s.z.toFixed(0)}, backing out`);
        await set('KeyW', false); await set('KeyD', false); await set('KeyA', false);
        await set('KeyS', true); await set(err > 0 ? 'KeyA' : 'KeyD', true); await p.waitForTimeout(1800);
        await set('KeyS', false); await set('KeyA', false); await set('KeyD', false); slowT = (await st()).t; continue;
      }
      await set('KeyD', err > .06); await set('KeyA', err < -.06);
      const turn = Math.abs(err), want = turn > .9 ? 5 : turn > .4 ? 9 : d < 80 ? 10 : speed;
      await set('KeyW', s.speed < want); await set('KeyS', s.speed > want + 6);
      if (s.t - lastLog > 10) { lastLog = s.t; log(`   … ${d.toFixed(0)} m to go, ${(s.speed * 3.6).toFixed(0)} km/h at ${s.x.toFixed(0)},${s.z.toFixed(0)}`); }
      await p.waitForTimeout(150);
    }
    for (const k of [...keys]) await set(k, false);
    log(`   drove ${(s.t - t0).toFixed(0)}s, top ${(maxSp * 3.6).toFixed(0)} km/h, ${stucks} times stuck`);
    return s;
  }
  const press = async (k, wait = 400) => { await p.keyboard.press(k); await p.waitForTimeout(wait); const s = await st(); watch(s); return s; };
  return { walkTo, drive, press, watch };
};
