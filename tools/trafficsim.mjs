// Headless traffic sim with solid cars: CITY=0 SIM=240 node tools/trafficsim.mjs. Reports cars stuck, contacts, hard and damaging hits by kind.
const R=new URL('../src/', import.meta.url).href;
const { generate } = await import(R+'world.js'); const C = await import(R+'common.js'); const { S, initGround } = C; const { initCity } = await import(R+'city.js');
const L = await import(R+'life.js'); const { env } = await import(R+'env.js').catch(()=>({env:{hour:12}}));
const w = generate(); S.world=w; initGround(w); S.cities=w.cities; initCity(w.buildings); S.vehicles=[]; S.t=0; S.rough=.3; S.wet=0; S.night=0; S.quality=2; S.gangHate=[0,0,0]; S.mode='foot'; S.wanted=0;
const city = w.cities[+(process.env.CITY||0)];
S.player={x:city.cx,z:city.cz,y:city.y+.2,yaw:0,vx:0,vz:0,vy:0,ph:0,pose:0,hp:100,ground:true,weapon:'fists',downT:0}; S.camX=city.cx; S.camZ=city.cz;
L.initLife(w);
const MASS={bus:4,truck:3,moto:.3};
const lo=[0,0]; const local=(c,x,z)=>{const dx=x-c.x,dz=z-c.z,sn=Math.sin(c.yaw),cs=Math.cos(c.yaw);lo[0]=dx*cs-dz*sn;lo[1]=dx*sn+dz*cs;};
let hits=0,hard=0,H7=0;const HK={};const CT={};const EV=[];const ST={};const LAT=[];const PAIRS=new Set();
function bump(me,o){const mm=MASS[me.st.body]||1;const fx=Math.sin(o.yaw),fz=Math.cos(o.yaw),h=o.st.l*.36;for(let k=-1;k<=1;k++){const qx=o.x+fx*h*k,qz=o.z+fz*h*k;local(me,qx,qz);const r=o.st.w/2,px=me.st.w/2+r-Math.abs(lo[0]),pz=me.st.l/2+r-Math.abs(lo[1]);if(px<=0||pz<=0)continue;const sn=Math.sin(me.yaw),cs=Math.cos(me.yaw);let nl=0,nf=0,pen;if(px<pz){nl=Math.sign(lo[0]||1);pen=px}else{nf=Math.sign(lo[1]||1);pen=pz}const nx=nl*cs+nf*sn,nz=-nl*sn+nf*cs,om=MASS[o.st.body]||1,wm=om/(mm+om),wo=mm/(mm+om);me.x-=nx*pen*wm;me.z-=nz*pen*wm;o.x+=nx*pen*wo;o.z+=nz*pen*wo;const vn=(o.vx-me.vx)*nx+(o.vz-me.vz)*nz;hits++;{const pa=me.ai?.parked?1:0,pb=o.ai?.parked?1:0;const key=(pa+pb)===2?'parked-parked':(pa+pb)===1?'moving-parked':'moving-moving';CT[key]=(CT[key]||0)+1;if(key==='moving-moving'){PAIRS.add(me);const jx=((me.x-city.x0)%48+48)%48,jz=((me.z-city.z0)%48+48)%48;const nearJ=(Math.min(jx,48-jx)<14&&Math.min(jz,48-jz)<14);const dot=Math.sin(me.yaw)*Math.sin(o.yaw)+Math.cos(me.yaw)*Math.cos(o.yaw);const kind=(nearJ?'junction':'midblock')+(dot>.7?'-same':dot<-.7?'-opposite':'-cross');CT[kind]=(CT[kind]||0)+1;if(kind.endsWith('opposite')){const k2=[me.style,o.style].sort().join('/');ST[k2]=(ST[k2]||0)+1;const la=Math.abs((o.x-me.x)*Math.cos(me.yaw)-(o.z-me.z)*Math.sin(me.yaw));LAT.push(la);}}}if(vn<0){const j=-1.3*vn;me.vx-=nx*j*wm;me.vz-=nz*j*wm;o.vx+=nx*j*wo;o.vz+=nz*j*wo;if(-vn>3)hard++;if(-vn>7){H7++;const jx=((me.x-city.x0)%48+48)%48,jz=((me.z-city.z0)%48+48)%48;const inC=me.x>city.x0&&me.x<city.x1&&me.z>city.z0&&me.z<city.z1;const nj=inC&&(Math.min(jx,48-jx)<14&&Math.min(jz,48-jz)<14);const dot=Math.sin(me.yaw)*Math.sin(o.yaw)+Math.cos(me.yaw)*Math.cos(o.yaw);const k=(inC?(nj?'junction':'street'):'highway')+(dot>.7?'-same':dot<-.7?'-opp':'-cross')+(me.ai?.parked||o.ai?.parked?'-parked':'')+(me.ai?.chase||o.ai?.chase?'-police':'');HK[k]=(HK[k]||0)+1;}}break;}}
const sep=()=>{const cs=S.vehicles.filter(c=>c.kind==='car'&&!c.gone);for(let i=0;i<cs.length;i++)for(let j=i+1;j<cs.length;j++){const a=cs[i],b=cs[j];if(Math.abs(a.x-b.x)>9||Math.abs(a.z-b.z)>9)continue;bump(a,b);}};
const SIM=+(process.env.SIM||240), dt=1/30; const stuck=new Map(); let t=0; const samples=[];
for(;t<SIM;t+=dt){S.t=t; env.hour=12; L.updateLife(dt); sep();
 if(Math.round(t*30)%30===0){const cs=S.vehicles.filter(c=>c.kind==='car'&&!c.gone&&c.driver==='ai'&&!c.ai?.parked); let mv=0,st=0; for(const c of cs){ if(c.speed<.4){const k=(stuck.get(c)||0)+1;stuck.set(c,k);if(k>25)st++;}else{stuck.set(c,0);mv++;} } samples.push([cs.length,mv,st]); } }
const last=samples.slice(-60); const avg=i=>(last.reduce((a,s)=>a+s[i],0)/last.length).toFixed(1);
console.log('city',city.name,'sim',SIM,'s | moving cars (avg of last 60 s):',avg(0),'total',avg(1),'moving',avg(2),'stuck>25s','| contacts',hits,'hard hits(>3 m/s)',hard);

console.log(JSON.stringify(CT),'distinct moving cars involved in moving-moving contact:',PAIRS.size);
const cs=S.vehicles.filter(c=>c.kind==='car'&&!c.gone&&c.driver==='ai'&&!c.ai?.parked&&(stuck.get(c)||0)>25);for(const c of cs.slice(0,6)){const nb=S.vehicles.filter(o=>o!==c&&o.kind==='car'&&Math.hypot(o.x-c.x,o.z-c.z)<9).map(o=>o.style+(o.ai?.parked?'(parked)':'')+'@'+Math.hypot(o.x-c.x,o.z-c.z).toFixed(1));console.log('stuck',c.style,c.x|0,c.z|0,'speed',c.speed.toFixed(2),'ignore',c.ai.ignore?.toFixed(1),'near',nb.join(','));}

for(const c of cs.slice(0,4)){const o=S.vehicles.find(q=>q!==c&&q.kind==='car'&&Math.hypot(q.x-c.x,q.z-c.z)<7);if(!o)continue;console.log(c.style,'yaw',(c.yaw*57.3|0),'pos',c.x.toFixed(1),c.z.toFixed(1),'id',c.ai.id,'edge',c.ai.a,c.ai.b,'rab',c.ai.rx.toFixed(0),c.ai.rz.toFixed(0),'|',o.style,'yaw',(o.yaw*57.3|0),'pos',o.x.toFixed(1),o.z.toFixed(1),'id',o.ai?.id,'parked',o.ai?.parked,'spd',o.speed.toFixed(2));}

console.log(Object.entries(ST).sort((a,b)=>b[1]-a[1]).slice(0,8).map(e=>e.join(':')).join('  '));LAT.sort((a,b)=>a-b);console.log('lateral gap at opposite contacts: median',LAT[LAT.length>>1]?.toFixed(2),'p10',LAT[LAT.length/10|0]?.toFixed(2));

console.log('damaging hits (>7 m/s):',H7);

console.log(JSON.stringify(HK));
