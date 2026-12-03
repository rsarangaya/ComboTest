// Play-test: the tutorial quests (First Steps, Street Wise) complete from real input.
module.exports = async (B) => {
  const { p, log } = B, ev = (f, a) => p.evaluate(f, a);
  await p.waitForTimeout(2500);
  const st = () => ev(async () => { const q = (await import('./src/quests.js')).Q; return { main: q.main, tut: JSON.stringify(q.tut), line: document.getElementById('quest')?.innerText?.replace(/\n/g, ' | ') }; });
  log('start', JSON.stringify(await st()));
  await p.keyboard.down('KeyW'); await p.keyboard.down('ShiftLeft'); await p.waitForTimeout(3500); await p.keyboard.up('ShiftLeft'); await p.keyboard.up('KeyW');
  log('after run', JSON.stringify(await st()));
  await p.keyboard.press('Space'); await p.waitForTimeout(900);
  log('after jump', JSON.stringify(await st()));
  for (let i = 0; i < 4; i++) { await p.keyboard.press('Space'); await p.waitForTimeout(300); }   // dismiss Nora's text
  log('dialog closed?', JSON.stringify(await ev(() => document.getElementById('dlg').style.display)));
  await p.mouse.down(); await p.waitForTimeout(120); await p.mouse.up(); await p.waitForTimeout(500);
  await p.keyboard.press('KeyR'); await p.waitForTimeout(400);
  log('after punch+kick', JSON.stringify(await st()));
  await p.waitForTimeout(1500);
  log('final', JSON.stringify(await st()));
};
