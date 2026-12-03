module.exports = async (B) => { const { p, log } = B; await p.waitForTimeout(6000);
 log('visible within 60 m:', await p.evaluate(async () => { const lf = await import('./src/life.js'), C = window.__combo; return [lf.witnessCount(C.P.x, C.P.y + 1.4, C.P.z, 60, null), lf.witnessCount(C.P.x, C.P.y + 1.4, C.P.z, 120, null)]; })); };
