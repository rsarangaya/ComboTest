// A player bot: real key presses and mouse moves only. Reads the HUD the way a player would (compass target), writes a log.
const { chromium } = require('playwright');
const fs = require('fs');

const LOG = []; const LF = process.env.LOGF || 'botlog.txt'; fs.writeFileSync(LF, ''); const log = (...a) => { const s = a.join(' '); LOG.push(s); fs.appendFileSync(LF, s + '\n'); };
(async () => {
  const b = await chromium.launchPersistentContext((process.env.PROFILE || '/tmp/combo-profile'), { viewport: { width: +(process.env.VW || 800), height: +(process.env.VH || 450) }, args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader'] });
  const p = b.pages()[0] || await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.addInitScript(() => { const cfg = new WeakMap(); GPUCanvasContext.prototype.configure = function (c) { cfg.set(this, { ...c }); }; GPUCanvasContext.prototype.getCurrentTexture = function () { const c = cfg.get(this); if (!c.tex || c.tex.width !== this.canvas.width) c.tex = c.device.createTexture({ size: [this.canvas.width, this.canvas.height], format: c.format, usage: GPUTextureUsage.RENDER_ATTACHMENT }); return c.tex; }; });
  await p.goto('http://localhost:8124/' + (process.env.Q || ''));
  await p.waitForSelector('#menu .logo', { timeout: 60000 });
  if (process.env.SLOT) { await p.click('text=Load Game'); await p.waitForTimeout(300); await p.click('.slotbtn >> nth=' + (process.env.SLOT - 1)); } else await p.click('text=New Game');
  await p.waitForTimeout(800);
  const st = () => p.evaluate(() => { const C = window.__combo, S = C.S, P = C.P, v = S.vehicle, t = C.questTarget();
    const h = v || P; return { mode: S.mode, x: h.x, y: h.y, z: h.z, yaw: v ? v.yaw : P.yaw, camYaw: C.cam.yaw, speed: v ? (v.airspeed || v.speed) : Math.hypot(P.vx, P.vz), t: S.t,
      quest: document.querySelector('#qbox b')?.textContent, goal: document.querySelector('#qbox .d')?.textContent, prompt: document.getElementById('prompt').innerText, toast: S.msg?.text || '',
      dlg: document.getElementById('dlg').style.display !== 'none' ? document.getElementById('dlg').innerText : '', tx: t?.x, tz: t?.z, money: document.getElementById('money').innerText, fps: S.perf?.fps,
      agl: v && v.kind === 'plane' ? v.y - 0 : 0, hp: v ? v.hp : 0, hurt: v ? v.lastHurt : '', ground: v ? v.onGround : P.ground }; });
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  // look toward a bearing by moving the mouse (yaw decreases when the mouse moves right)
  const lookAt = async (s, tx, tz) => { const want = Math.atan2(tx - s.x, tz - s.z), d = wrap(s.camYaw - want); await mouse(d / .0023, 0); };
  const mouse = (dx, dy) => p.evaluate(([dx, dy]) => dispatchEvent(new MouseEvent('mousemove', { movementX: dx, movementY: dy })), [dx, dy]);
  const click = async () => { await p.mouse.down(); await p.waitForTimeout(60); await p.mouse.up(); };
  const hold = async (keys, ms) => { for (const k of keys) await p.keyboard.down(k); await p.waitForTimeout(ms); for (const k of keys) await p.keyboard.up(k); };
  const save = async n => { await p.keyboard.press('Escape'); await p.waitForTimeout(300); await p.click('text=Save Game'); await p.waitForTimeout(200); await p.click('.slotbtn >> nth=' + (n - 1)); await p.waitForTimeout(300); if (await p.$('text=Yes')) await p.click('text=Yes'); await p.waitForTimeout(400); log('   saved to slot', n); };
  global.B = { p, st, lookAt, hold, log, wrap, mouse, click, save };
  const script = require(process.argv[2]);
  try { await script(global.B); } catch (e) { log('SCRIPT ERROR', e.message); }
  log('PAGE ERRORS:', errs.length ? [...new Set(errs)].join(' | ') : 'none');

  await b.close();
})();
