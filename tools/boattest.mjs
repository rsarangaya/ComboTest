const R = new URL('../src/', import.meta.url).href;
const { generate } = await import(R + 'world.js'); const { S, initGround } = await import(R + 'common.js'); const { initCity } = await import(R + 'city.js'); const { Boat } = await import(R + 'vehicles.js');
const w = generate(); S.world = w; initGround(w); S.cities = w.cities; initCity(w.buildings); S.vehicles = []; S.t = 0;
const type = process.argv[2] || 'cargo';
for (let k = 0; k < 16; k++) { const a = k / 16 * 6.283, x = -250 + Math.cos(a) * 2750, z = 100 + Math.sin(a) * 2600;
  const b = new Boat(x, z, a + Math.PI / 2, type); let moved = 0;
  for (let i = 0; i < 600; i++) { b.step(1 / 30, { throttle: 1, steer: 0, brake: false }); }
  console.log(k, x.toFixed(0), z.toFixed(0), 'v', b.v.toFixed(2), 'moved', Math.hypot(b.x - x, b.z - z).toFixed(0)); }
