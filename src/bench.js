// ?bench: a 45 second scripted run that measures frame time on the machine it runs on and prints a report to copy.
// Phases: stand in a busy street at noon, run through the city, then the same at night in a storm.
import { Q } from './quests.js';
const PHASES = [['street, noon', 12, 'clear', 0], ['running, noon', 12, 'clear', 1], ['night storm, running', 23, 'storm', 1]];
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))];

export async function run(C) {
  Q.main = 12; Q.dialog = null;
  const box = document.createElement('pre');
  box.style.cssText = 'position:fixed;left:12px;top:12px;z-index:99;margin:0;padding:10px 14px;background:rgba(0,0,0,.78);color:#dfe;font:12px/1.4 monospace;border-radius:8px;max-width:92vw;white-space:pre-wrap';
  document.body.appendChild(box);
  const c = C.S.world.cities[0], res = [];
  C.P.x = c.cx; C.P.z = c.cz + 20; C.P.y = 5; C.cam.yaw = .6;
  for (let i = 0; i < PHASES.length; i++) {
    const [name, hour, kind, run] = PHASES[i];
    C.env.dayOff += hour - C.env.hour; C.env.force = kind === 'clear' ? null : kind;
    box.textContent = `Benchmark ${i + 1}/${PHASES.length}: ${name}\nKeep this tab focused and visible.`;
    await new Promise(r => setTimeout(r, 2500));                     // let the sky, crowd and streaming settle
    if (run) { C.keys.add('KeyW'); C.keys.add('ShiftLeft'); }
    const ft = []; let last = performance.now(); const t0 = last, p0 = C.S.perf;
    await new Promise(done => {
      const tick = now => {
        ft.push(now - last); last = now;
        if (run) C.cam.yaw += .004;
        if (now - t0 < 12000) requestAnimationFrame(tick); else done();
      };
      requestAnimationFrame(tick);
    });
    C.keys.delete('KeyW'); C.keys.delete('ShiftLeft');
    ft.shift(); const s = ft.slice().sort((a, b) => a - b), avg = ft.reduce((a, b) => a + b, 0) / ft.length, P = C.S.perf || {};
    res.push({ name, fps: 1000 / avg, low1: 1000 / pct(s, .99), worst: s[s.length - 1], hitches: ft.filter(x => x > 33.4).length, n: ft.length, calls: P.calls, tris: P.tris, boxes: P.boxes, round: P.round, civs: P.civs, scale: P.scale });
  }
  const P = C.S.perf || {}, L = C.S.load || {};
  const out = [`BENCHMARK  ${new Date().toISOString().slice(0, 16)}`,
    `${P.backend} · ${P.w}x${P.h} (screen ${screen.width}x${screen.height} @${devicePixelRatio}x) · ${navigator.hardwareConcurrency} threads · quality ${C.S.quality}`,
    `load ${Math.round(L.total)} ms (gfx ${Math.round(L.gfx)}, world ${Math.round(L.world)})`, ''];
  for (const r of res) out.push(`${r.name.padEnd(22)} ${r.fps.toFixed(0).padStart(4)} fps avg · ${r.low1.toFixed(0).padStart(4)} fps 1% low · worst ${r.worst.toFixed(0)} ms · ${r.hitches}/${r.n} frames over 33 ms`,
    `${''.padEnd(22)} ${r.calls} calls · ${(r.tris / 1000).toFixed(0)}k tris · ${r.boxes} boxes · ${r.round} round · render scale ${(r.scale || 1).toFixed(1)}`);
  out.push('', 'Target: 60 fps avg, 1% low above 45, no hitches.');
  box.textContent = out.join('\n');
  const b = document.createElement('button'); b.textContent = 'Copy report'; b.style.cssText = 'display:block;margin-top:8px;padding:5px 12px;font:12px sans-serif;cursor:pointer';
  b.onclick = () => { navigator.clipboard?.writeText(out.join('\n')); b.textContent = 'Copied'; }; box.appendChild(b);
  window.__bench = res;
}
