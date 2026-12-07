// Planet maths check: node tools/planettest.mjs (island stays flat, curvature beyond, gravity, patch build times)
const R_=new URL('../src/', import.meta.url).href;
const { generate, HALF, GRID, N } = await import(R_+'world.js'); const P = await import(R_+'planet.js');
const w=generate(); P.setIsland(w.heights,N,HALF,GRID);
const R=P.PLANET.R;
// island surface point is flat
console.log('surfacePoint(1000,500,10)=',P.surfacePoint(1000,500,10).map(v=>v.toFixed(2)).join(','));
console.log('pointAlt of (1000,10,500):',P.pointAlt(1000,10,500).toFixed(3),' ground there:',P.groundAlt(1000,10,500).toFixed(2));
for (const d of [3000,6000,9000,20000,60000,150000]) { const a=d/R; const p=P.surfacePoint(Math.sin(a)*R*0+d,0,0); console.log('chart dist',d,'point',p.map(v=>v.toFixed(0)).join(','),'alt',P.pointAlt(...p).toFixed(2),'gravity y',P.gravityAt(...p).y.toFixed(4)); }
let t0=performance.now(); let n=0; for(let l=0;l<=11;l++){ const r=P.patchData(0,l,0,0); n+=r.verts.length/9;} console.log('12 patches built in',(performance.now()-t0).toFixed(0),'ms, verts',n);
t0=performance.now(); for(let k=0;k<30;k++) P.patchData(2,9,200+k,300); console.log('30 level-9 patches',(performance.now()-t0).toFixed(0),'ms');
const nn=[0,0,0]; P.groundNormal(0,5,0,nn); console.log('normal on island',nn.map(v=>v.toFixed(3)));
const q=P.surfacePoint(40000,10000,0); P.groundNormal(q[0],q[1],q[2],nn); console.log('normal at 40km',nn.map(v=>v.toFixed(3)),'h',P.groundAlt(...q).toFixed(0));
