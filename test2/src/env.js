// Time of day and weather. Both are pure functions of game time (after openworldtest's rules/daynight.js and rules/weather.js):
// nothing to save, almost nothing to compute. Spells of weather blend into each other; the first is always clear.
export const DAY = 1440, START_HOUR = 10;             // 24 minutes a day
export const SPELL = 180, BLEND = 35;
export const KINDS = ['clear', 'cloudy', 'rain', 'storm', 'fog'];
const ODDS = [['clear', 44], ['cloudy', 23], ['rain', 15], ['storm', 9], ['fog', 9]];
// cloud, rain, fog, storm (0..1)
const LOOK = { clear: [.05, 0, 0, 0], cloudy: [.6, 0, .05, 0], rain: [.85, .75, .25, .1], storm: [1, 1, .3, 1], fog: [.5, 0, 1, 0] };
export const env = { seed: (Math.random() * 1e9) | 0, hour: START_HOUR, dayOff: 0, kind: 'clear', force: null, cloud: 0, rain: 0, fog: 0, storm: 0, night: 0, dusk: 0, sun: [.42, .62, -.66], sunCol: [1.12, .98, .82], fogCol: [.7, .79, .88], fogK: 1 / 3300, rough: 1, flash: 0, bolt: 8 };

const hash = (a, b) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b, 0xc2b2ae35); h ^= h >>> 13; h = Math.imul(h, 0x27d4eb2f); return (h ^ h >>> 16) >>> 0; };
function spellKind(k) {
  if (k < 1) return hash(env.seed, 3) % 3 ? 'clear' : 'cloudy';
  let r = hash(k + env.seed, 77) % 100;
  for (const [kind, w] of ODDS) if ((r -= w) < 0) return kind;
  return 'clear';
}
export const LABEL = { clear: 'Clear', cloudy: 'Cloudy', rain: 'Rain', storm: 'Storm', fog: 'Fog' };
export const clockText = h => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
const mix = (a, b, t) => a + (b - a) * t;
const NOON = [1.12, .98, .82], DUSKC = [1.25, .62, .32], MOON = [.16, .2, .32], SKYF = [.7, .79, .88], DUSKF = [.92, .66, .48], GREY = [.55, .58, .62], NIGHTF = [.035, .05, .085], FOGN = [.08, .09, .11], FOGD = [.74, .76, .78], _day = [0, 0, 0];
const mix3 = (o, a, b, t) => { o[0] = mix(a[0], b[0], t); o[1] = mix(a[1], b[1], t); o[2] = mix(a[2], b[2], t); return o; };

export function updateEnv(t, dt, onThunder) {
  // clock: 06:00-20:00 is day; the sun swings from east to west, the moon lights the night from the other side
  const h = env.hour = ((START_HOUR + env.dayOff + t / DAY * 24) % 24 + 24) % 24;
  const a = (h - 6) / 24 * Math.PI * 2, el = Math.sin(a);
  env.night = Math.min(1, Math.max(0, (.05 - el) / .25));
  env.dusk = Math.max(0, 1 - Math.abs(el - .05) / .25) * (1 - env.night * .7);
  const up = el > -.03 ? Math.max(.12, el) : Math.max(.35, -el), az = el > -.03 ? Math.cos(a) : -Math.cos(a), k = Math.sqrt(1 - up * up);
  env.sun[0] = az * k * .8; env.sun[1] = up; env.sun[2] = -.6 * k; const l = Math.hypot(...env.sun); env.sun[0] /= l; env.sun[1] /= l; env.sun[2] /= l;
  // weather
  const sp = Math.floor(t / SPELL), u = Math.min(1, (t - sp * SPELL) / BLEND), e = u * u * (3 - 2 * u);
  const now = env.force || spellKind(sp), prev = env.force || spellKind(sp - 1);
  env.kind = now;
  const A = LOOK[now], B = LOOK[prev];
  env.cloud = mix(B[0], A[0], e); env.rain = mix(B[1], A[1], e); env.fog = mix(B[2], A[2], e); env.storm = mix(B[3], A[3], e);
  env.rough = 1 + .9 * env.storm + .4 * env.rain;
  // light colour: white noon, orange dusk, blue moonlight, grey under thick cloud
  const N = env.night, D = env.dusk, C = env.cloud;
  mix3(env.sunCol, NOON, DUSKC, D);
  mix3(env.sunCol, env.sunCol, MOON, N);
  const dim = 1 - C * .72; env.sunCol[0] *= dim; env.sunCol[1] *= dim; env.sunCol[2] *= dim;
  const day = mix3(_day, SKYF, DUSKF, D);
  mix3(day, day, GREY, C * .8);
  mix3(env.fogCol, day, NIGHTF, N);
  if (env.fog > 0) mix3(env.fogCol, env.fogCol, N > .5 ? FOGN : FOGD, env.fog * .8);
  env.fogK = 1 / (3300 / (1 + env.rain * 1.2 + env.storm * .8 + env.fog * 9));
  // lightning
  env.flash = Math.max(0, env.flash - dt * 4);
  if (env.storm > .6) { env.bolt -= dt; if (env.bolt <= 0) { env.bolt = 4 + Math.random() * 10; env.flash = 1; if (onThunder) onThunder(.4 + Math.random() * 2.5); } }
  return env;
}
export function skipHours(n) { env.dayOff += n; }
env.dayOff = (hash(env.seed, 9) % 9) - 2;           // every session starts at a different hour of the day

// rain streaks on a small overlay canvas: cheap, sharp enough, nothing on the GPU
const MAX = 260;
let cv = null, g = null, flashEl = null;
const drops = Array.from({ length: MAX }, () => ({ x: Math.random(), y: Math.random(), s: .7 + Math.random() * .7 }));
export function drawRain(dt, indoor, wind) {
  if (!cv) {
    cv = document.createElement('canvas'); cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:4;display:none';
    flashEl = document.createElement('div'); flashEl.style.cssText = 'position:fixed;inset:0;background:#e4ecff;opacity:0;pointer-events:none;z-index:4';
    document.body.append(cv, flashEl); g = cv.getContext('2d');
  }
  const op = indoor ? 0 : env.flash > .6 ? .4 : env.flash > .3 ? 0 : env.flash * .5;
  if (flashEl._o !== op) { flashEl._o = op; flashEl.style.opacity = op; }
  const n = indoor ? 0 : Math.round(MAX * env.rain);
  if (!n) { if (cv.style.display !== 'none') cv.style.display = 'none'; return; }
  const H = 360, W = Math.round(H * innerWidth / innerHeight);
  if (cv.width !== W) { cv.width = W; cv.height = H; }
  cv.style.display = 'block'; g.clearRect(0, 0, W, H);
  g.strokeStyle = 'rgba(190,210,235,.42)'; g.lineWidth = 1; g.beginPath();
  const slant = wind + env.storm * .25;
  for (let i = 0; i < n; i++) {
    const d = drops[i];
    d.y += dt * d.s * 1.6; d.x += dt * d.s * slant * .5;
    if (d.y > 1) { d.y -= 1; d.x = Math.random(); } if (d.x > 1) d.x -= 1; if (d.x < 0) d.x += 1;
    const x = d.x * W, y = d.y * H;
    g.moveTo(x, y); g.lineTo(x - slant * 6 * d.s, y - 14 * d.s);
  }
  g.stroke();
}
