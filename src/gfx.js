// Renderer: WebGPU first (high-performance adapter), automatic WebGL2 fallback.
// Five programs cover the whole game:
//   box     – every building, car, person, tree, boat, plane and bit of debris is an instanced box
//             (18 vertices: only the three faces that look at the camera), detail is painted by the shader
//   terrain – the island, one static mesh
//   water   – camera-centred polar grid with Gerstner waves, shallows read from a seabed texture
//   sky     – full-screen gradient, sun and drifting clouds, drawn last into untouched pixels
//   shadow  – soft blob shadows under things that move
import { BHALF, BATHY } from './world.js';
import { PLANET, CENTRE, MOON } from './planet.js';

export const WAVES = [            // dir x, dir z, wavelength, amplitude
  [.8, .6, 62, .34], [.2, .98, 33, .2], [-.6, .8, 18, .11], [.95, -.3, 9.5, .05],
];
const G = 9.81;
const WK = WAVES.map(([dx, dz, L, A]) => { const k = 2 * Math.PI / L, l = Math.hypot(dx, dz); return [dx / l, dz / l, k, A, Math.sqrt(G * k)]; });
export function waveHeight(x, z, t) {
  let h = 0;
  for (let i = 0; i < 4; i++) { const w = WK[i]; h += w[3] * Math.sin((w[0] * x + w[1] * z) * w[2] - w[4] * t); }
  return h;
}
const f = v => { const s = String(v); return s.includes('.') || s.includes('e') ? s : s + '.0'; };
const WAVE_WGSL = WK.map(w => `vec4f(${f(w[0])}, ${f(w[1])}, ${f(w[2])}, ${f(w[3])})`).join(', ');
const OMEGA_WGSL = WK.map(w => f(w[4])).join(', ');
const PR_ = PLANET.R, MR_ = MOON.R;
const WAVE_GLSL = WK.map(w => `vec4(${f(w[0])}, ${f(w[1])}, ${f(w[2])}, ${f(w[3])})`).join(', ');

export const UBO_FLOATS = 52;   // vp(16) eye(4) sun(4) fog(4) prm(4: reversedZ, night, cloud, wet) camR camU camF ext(4: sun colour, lightning) wx(4: wave roughness, storm)

// ════════════════════════════════ WGSL ════════════════════════════════
const W_COMMON = /* wgsl */`
struct U { vp: mat4x4f, eye: vec4f, sun: vec4f, fog: vec4f, prm: vec4f, camR: vec4f, camU: vec4f, camF: vec4f, ext: vec4f, wx: vec4f };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var bathyTex: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
const WAVES = array<vec4f, 4>(${WAVE_WGSL});
const OMEGA = array<f32, 4>(${OMEGA_WGSL});
const PR = ${f(PR_)}; const PC = vec3f(0.0, ${f(CENTRE[1])}, 0.0); const MC = vec3f(${MOON.pos.map(f).join(', ')}); const MR = ${f(MR_)};
fn hash2(q: vec2f) -> f32 { var p3 = fract(vec3f(q.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
fn hash3(q: vec3f) -> f32 { var p3 = fract(q * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
fn dashA(v: f32, px: f32) -> f32 { let f = fract(v); return smoothstep(0.5 - px, 0.5 + px, f) * (1.0 - smoothstep(1.0 - px * 2.0, 1.0, f)); }
fn vnoise(p: vec2f) -> f32 {
  let i = floor(p); var f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2f(1, 0)), f.x), mix(hash2(i + vec2f(0, 1)), hash2(i + vec2f(1, 1)), f.x), f.y);
}
fn sunDir() -> vec3f { return u.sun.xyz; }
fn horizon(d: vec3f) -> vec3f {
  let s = max(dot(d, sunDir()), 0.0);
  return u.fog.rgb + vec3f(1.0, 0.72, 0.42) * pow(s, 6.0) * 0.35 * (1.0 - u.prm.z) * (1.0 - u.prm.y);
}
fn skyColor(d: vec3f) -> vec3f {
  let oc = u.eye.xyz - PC; let rc = length(oc); let upL = oc / rc;                       // local up: the planet is round, so up is not always +y
  let sp = smoothstep(16000.0, 90000.0, rc - PR);                                         // 0 in the lower air, 1 in space
  var exv = cross(vec3f(0.0, 0.0, -1.0), upL); let exl = length(exv); if (exl < 0.0001) { exv = vec3f(1.0, 0.0, 0.0); } else { exv = exv / exl; }
  let nor = cross(upL, exv); let dl = vec3f(dot(d, exv), dot(d, upL), -dot(d, nor));
  let h = clamp(dl.y, 0.0, 1.0); let night = max(u.prm.y, sp); let cloud = u.prm.z * (1.0 - sp);
  let zen = mix(mix(vec3f(0.18, 0.38, 0.72), vec3f(0.42, 0.45, 0.5), cloud), vec3f(0.008, 0.014, 0.04), night);
  var c = mix(horizon(d) * (1.0 - sp), zen, pow(h, 0.5));
  let s = max(dot(d, sunDir()), 0.0);
  c += u.ext.rgb * (pow(s, 900.0) * 6.0 + pow(s, 40.0) * 0.16 * (1.0 - sp)) * (1.0 - cloud) * (1.0 - cloud);
  if (dl.y > 0.01) {
    let uv = dl.xz / (dl.y + 0.08) * 0.9 + vec2f(u.eye.w * 0.004, u.eye.w * 0.0015) * (1.0 + u.wx.y * 3.0);
    let st = step(0.9965, hash2(floor(dl.xz / (dl.y + 0.3) * 260.0))) * night * (1.0 - cloud) * smoothstep(0.05, 0.3, dl.y);
    c += vec3f(st);
    let n = vnoise(uv * 1.3) * 0.55 + vnoise(uv * 2.9 + 7.0) * 0.3 + vnoise(uv * 6.1 - 3.0) * 0.15;
    let cov = smoothstep(0.52 - cloud * 0.5, 0.78 - cloud * 0.3, n) * smoothstep(0.01, 0.2, dl.y) * (1.0 - sp);
    let lit = mix(vec3f(1.0, 0.97, 0.92) * (0.85 + 0.25 * s), vec3f(0.36, 0.38, 0.42), cloud * 0.55 + u.wx.y * 0.35) * mix(vec3f(1.0), u.ext.rgb * 0.7 + 0.2, 0.5) * (1.0 - night * 0.88) + u.ext.w * 0.8;
    c = mix(c, lit, cov * (0.85 + cloud * 0.15));
  }
  if (sp > 0.02) {                                                                         // from high up: stars in every direction, and the air glowing round the edge of the planet
    c += vec3f(step(0.9975, hash3(floor(d * 320.0)))) * sp;
    let b = dot(oc, d);
    if (b < 0.0) {
      let closest = sqrt(max(rc * rc - b * b, 0.0)); let gl = exp(-max(closest - PR, 0.0) / 8000.0);
      let lit = smoothstep(-0.25, 0.45, dot(normalize(oc + d * (-b)), sunDir()));
      c += vec3f(0.22, 0.5, 1.0) * gl * (0.15 + 0.85 * lit) * 1.5 * smoothstep(0.02, 0.4, sp);
    }
  }
  let mc = MC - u.eye.xyz; let mb = dot(mc, d);                                           // the moon, lit by the same sun
  if (mb > 0.0) {
    let d2 = dot(mc, mc) - mb * mb;
    if (d2 < MR * MR) {
      let t = mb - sqrt(MR * MR - d2); var nm = normalize(d * t - mc);
      // seen close, the ground has texture: craters and rocks at scales from 2 km down to a few metres, faded in as the surface gets near
      let pm = (d * t - mc) * 1.0; let near = 1.0 - smoothstep(4000.0, 60000.0, t);
      let g1 = vnoise(pm.xz * 0.0006 + pm.y * 0.00037); let g2 = vnoise(pm.xz * 0.004 + pm.y * 0.0026); let g3 = vnoise(pm.xz * 0.03 + pm.y * 0.02); let g4 = vnoise(pm.xz * 0.2 + pm.y * 0.14);
      let cr = smoothstep(0.42, 0.5, abs(g1 - 0.5) * 2.0 + 0.0) * 0.0 + (1.0 - smoothstep(0.0, 0.12, abs(g2 - 0.5))) * 0.35;
      nm = normalize(nm + near * vec3f(g3 - 0.5, 0.0, g4 - 0.5) * 0.35);
      let lt = max(dot(nm, sunDir()), 0.0);
      let tex = (0.78 + 0.3 * vnoise(nm.xz * 14.0 + nm.y * 9.0) + 0.15 * vnoise(nm.xz * 40.0 + nm.y * 25.0)) * (1.0 - near * (cr + 0.25 * abs(g1 - 0.5) + 0.3 * g3));
      c = mix(c, vec3f(0.74, 0.73, 0.7) * tex * (0.03 + lt), 0.5 + 0.5 * night);
    }
  }
  return c;
}
fn skyCheap(d: vec3f) -> vec3f { return mix(horizon(d), mix(mix(vec3f(0.18, 0.38, 0.72), vec3f(0.42, 0.45, 0.5), u.prm.z), vec3f(0.008, 0.014, 0.04), u.prm.y), sqrt(clamp(d.y, 0.0, 1.0))); }
fn fogged(c: vec3f, w: vec3f) -> vec3f {
  let v = w - u.eye.xyz; let d = length(v);
  let k = d * u.fog.w;
  let f = 1.0 - exp(-k * k) * (1.0 - 0.0);
  return mix(c, horizon(v / max(d, 0.001)), clamp(f, 0.0, 1.0));
}
fn shade(base: vec3f, n: vec3f, w: vec3f, emit: vec3f, spec: f32) -> vec3f {
  var c: vec3f;
  if (u.sun.w > 0.5) {                               // indoors: ceiling light and a warm bounce
    let top = max(n.y, 0.0); let side = 1.0 - abs(n.y);
    c = base * (vec3f(0.42, 0.4, 0.38) + vec3f(0.62, 0.58, 0.5) * top + vec3f(0.2, 0.2, 0.22) * side * (0.6 + 0.4 * sin(w.x * 0.3)));
    c += emit;
    let d = length(w - u.eye.xyz);
    return mix(c, vec3f(0.12, 0.11, 0.1), clamp(d / 90.0, 0.0, 0.6));
  }
  let l = sunDir();
  let sun = max(dot(n, l), 0.0);
  let wet = u.prm.w * smoothstep(0.4, 0.9, n.y);
  var b = base * (1.0 - wet * 0.35);
  let amb = mix(vec3f(0.3, 0.27, 0.25), vec3f(0.42, 0.5, 0.66), n.y * 0.5 + 0.5) * (1.0 - u.prm.y * 0.84) * (1.0 - u.prm.z * 0.2) + u.ext.w * 0.7;
  c = b * (amb + u.ext.rgb * sun) + emit;
  let lum = dot(c, vec3f(0.299, 0.587, 0.114));
  c = mix(vec3f(lum), c, 1.14);                       // richer colour
  c = clamp(c, vec3f(0.0), vec3f(1.6)); c = mix(c, c * c * (3.0 - 2.0 * min(c, vec3f(1.0))), 0.22);   // gentle S-curve for contrast
  c = c / (1.0 + c * 0.1) * 1.08;                     // roll off highlights
  let sp = spec + wet * 0.8;
  if (sp > 0.0) {
    let v = normalize(u.eye.xyz - w); let h = normalize(v + l);
    c += u.ext.rgb * pow(max(dot(n, h), 0.0), 60.0) * sp * sun;
  }
  return fogged(c, w);
}
fn qrot(q: vec4f, v: vec3f) -> vec3f { let t = 2.0 * cross(q.xyz, v); return v + q.w * t + cross(q.xyz, t); }
`;

const W_BOX = W_COMMON + /* wgsl */`
struct VOut { @builtin(position) pos: vec4f, @location(0) w: vec3f, @location(1) n: vec3f, @location(2) color: vec3f, @location(3) lp: vec3f,
  @location(4) size: vec3f, @location(5) @interpolate(flat) mat: u32, @location(6) @interpolate(flat) face: u32, @location(7) @interpolate(flat) extra: f32,
  @location(8) @interpolate(flat) q: vec4f };
@vertex fn vs(@builtin(vertex_index) vi: u32, @location(0) a: vec4f, @location(1) b: vec4f, @location(2) q: vec4f, @location(3) c: vec4f) -> VOut {
  let le = qrot(vec4f(-q.xyz, q.w), u.eye.xyz - a.xyz);
  var quad = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1));
  let axis = vi / 6u; let s = select(-1.0, 1.0, le[axis] > 0.0);
  var n = vec3f(0); var ea = vec3f(0); var eb = vec3f(0);
  n[axis] = s; ea[(axis + 1u) % 3u] = s; eb[(axis + 2u) % 3u] = 1.0;
  let k = quad[vi % 6u];
  let lp = (n + ea * k.x + eb * k.y) * 0.5 * b.xyz;
  var o: VOut;
  o.w = a.xyz + qrot(q, lp);
  o.n = qrot(q, n);
  o.pos = u.vp * vec4f(o.w, 1.0);
  o.color = c.rgb; o.lp = lp; o.size = b.xyz;
  o.mat = u32(a.w); o.face = axis * 2u + select(0u, 1u, s > 0.0); o.extra = b.w; o.q = q;
  return o;
}
fn windows(cell: vec2f, fw: vec2f, x0: f32, x1: f32, y0: f32, y1: f32) -> f32 {
  let f = fract(cell);
  let wx = smoothstep(x0 - fw.x, x0 + fw.x, f.x) - smoothstep(x1 - fw.x, x1 + fw.x, f.x);
  let wy = smoothstep(y0 - fw.y, y0 + fw.y, f.y) - smoothstep(y1 - fw.y, y1 + fw.y, f.y);
  return wx * wy;
}
@fragment fn fs(i: VOut) -> @location(0) vec4f {
  var base = i.color; var emit = vec3f(0); var spec = 0.0;
  var n = normalize(i.n); let w = i.w; let mat = i.mat;
  // soft bevelled edges: tilt the normal near the box's edges (no extra geometry)
  let flat_ = mat == 3u || mat == 4u || mat == 7u || mat == 8u || mat == 11u || mat == 12u || mat == 14u || mat >= 16u;
  if (!flat_) {
    let hs = i.size * 0.5; let e = hs - abs(i.lp);
    let bw = select(clamp(min(min(i.size.x, i.size.y), i.size.z) * 0.06, 0.015, 0.25), i.extra, mat != 1u && i.extra > 0.0);
    let ax = i.face / 2u;
    let fa = vec3f(f32(ax == 0u), f32(ax == 1u), f32(ax == 2u));
    let nl = fa * select(-1.0, 1.0, (i.face & 1u) == 1u) + (1.0 - clamp(e / bw, vec3f(0), vec3f(1))) * sign(i.lp) * (1.0 - fa) * 0.85;
    n = normalize(qrot(i.q, nl));
  }
  // derivatives up front, in uniform control flow
  let hc = select(w.x, w.z, abs(n.x) > 0.5);
  let cell = vec2f(hc / 3.0, w.y / 3.0);
  let fw = fwidth(cell);
  let gw = fwidth(w.xz);
  let lw = fwidth(i.lp);
  let far = clamp((max(fw.x, fw.y) - 0.12) * 3.0, 0.0, 1.0);
  var facade = mat == 1u;
  if (mat >= 16u) { facade = (((mat - 16u) >> i.face) & 1u) == 1u; }
  let style = u32(i.extra + 0.5);
  if (facade) {
    if (abs(n.y) < 0.5) {
      let id = floor(cell) + vec2f(select(0.0, 37.0, abs(n.x) > 0.5), 0.0);
      let r = hash2(id);
      var win = 0.0;
      if (style == 0u) { win = windows(cell, fw, 0.06, 0.94, 0.14, 0.9); }
      else if (style == 1u) { win = windows(cell, fw, 0.28, 0.72, 0.3, 0.82); let sill = windows(cell, fw, 0.24, 0.76, 0.24, 0.3); base *= 1.0 - sill * 0.25; }
      else if (style == 2u) { win = windows(cell, fw, 0.2, 0.8, 0.62, 0.86) * step(0.5, fract(cell.x * 0.25)); base *= 0.9 + 0.1 * step(0.5, fract(hc * 2.0)); }
      else { win = windows(cell, fw, 0.4, 0.6, 0.4, 0.7) * step(0.66, fract(cell.x / 3.0)); base = mix(base, vec3f(0.78, 0.16, 0.13), step(0.5, fract(w.y / 6.0))); }
      win = mix(win, select(0.45, 0.25, style >= 1u), far);
      let v = normalize(w - u.eye.xyz);
      let refl = skyCheap(reflect(v, n));
      let glass = mix(vec3f(0.05, 0.08, 0.12), refl * 0.55, 0.45 + 0.3 * r);
      base = mix(base, glass, win);
      emit = vec3f(1.0, 0.72, 0.4) * win * step(0.9 - u.prm.y * 0.42, r) * mix(1.0 - far, 0.7, u.prm.y) * (0.35 + u.prm.y * 1.3);
      spec = win * 0.8;
      if (mat == 1u) { base *= 0.68 + 0.32 * smoothstep(0.0, 3.0, i.lp.y + i.size.y * 0.5); }
    } else { base *= 0.55 + 0.1 * hash2(floor(w.xz * 2.0)); }
  } else if (mat >= 16u) {                       // broken insides: raw concrete with a slab line per storey
    let p = floor(w * 2.5);
    base = mix(vec3f(0.36, 0.33, 0.31), i.color * 0.55, 0.3) * (0.75 + hash3(p) * 0.4);
    if (abs(fract(w.y / 3.0) - 0.5) < 0.05) { base *= vec3f(0.7, 0.5, 0.4); }
  } else if (mat == 2u) { emit = i.color; base = i.color * 0.3;
  } else if (mat == 3u) {                        // city floor: roads, kerbs, crossings, pavements
    if (n.y > 0.5) {
      let g = w.xz - floor(w.xz / 48.0) * 48.0;
      let dx = min(g.x, 48.0 - g.x); let dz = min(g.y, 48.0 - g.y);
      let fade = 1.0 - clamp(max(gw.x, gw.y) * 2.0 - 0.4, 0.0, 1.0);
      if (dx < 5.0 || dz < 5.0) {
        base = vec3f(0.13, 0.135, 0.15) * (0.85 + 0.3 * vnoise(w.xz * 0.7)) * (0.88 + 0.24 * vnoise(w.xz * 0.11));
        let lm = select(dz, dx, dz >= 5.0); let strip = f32((dx < 5.0) != (dz < 5.0));        // tyre tracks polish each lane, away from junctions
        base *= 1.0 - 0.16 * strip * fade * ((1.0 - smoothstep(0.0, 0.4, abs(lm - 1.7))) + (1.0 - smoothstep(0.0, 0.4, abs(lm - 3.1))));
        var mark = 0.0; var yel = 0.0;
        let px = clamp(max(gw.x, gw.y) * 0.7, 0.02, 0.6);                      // one pixel in world units: soften every painted edge by it so thin lines fade instead of shimmering
        if (dx < 5.0 && dz >= 9.0) { yel = (1.0 - smoothstep(0.13 - px, 0.13 + px, dx)) * dashA(w.z / 6.0, px / 6.0); mark = smoothstep(4.55 - px, 4.55 + px, dx) * (1.0 - smoothstep(4.7 - px, 4.7 + px, dx)); }
        if (dz < 5.0 && dx >= 9.0) { yel = max(yel, (1.0 - smoothstep(0.13 - px, 0.13 + px, dz)) * dashA(w.x / 6.0, px / 6.0)); mark = max(mark, smoothstep(4.55 - px, 4.55 + px, dz) * (1.0 - smoothstep(4.7 - px, 4.7 + px, dz))); }
        if (dx < 5.0 && dz >= 5.4 && dz < 8.6) { mark = max(mark, dashA(w.x * 0.9, px * 0.9) * (1.0 - smoothstep(4.2 - px, 4.2 + px, dx))); }
        if (dz < 5.0 && dx >= 5.4 && dx < 8.6) { mark = max(mark, dashA(w.z * 0.9, px * 0.9) * (1.0 - smoothstep(4.2 - px, 4.2 + px, dz))); }
        base = mix(base, vec3f(0.85, 0.85, 0.82), mark * fade);
        base = mix(base, vec3f(0.9, 0.72, 0.2), yel * fade);
      } else if (dx < 9.0 || dz < 9.0) {
        let t = fract(w.xz / 1.5);
        let grout = max(step(t.x, 0.05), step(t.y, 0.05)) * fade;
        base = vec3f(0.6, 0.59, 0.56) * (1.0 - grout * 0.15) * (0.92 + 0.1 * hash2(floor(w.xz / 1.5)));
        if (min(dx, dz) < 5.35) { base = vec3f(0.72, 0.71, 0.68); }
      } else {
        base = vec3f(0.5, 0.49, 0.47) * (0.9 + 0.1 * hash2(floor(w.xz / 3.0)));
      }
    } else { base = vec3f(0.45, 0.44, 0.42); }
  } else if (mat == 4u) {                        // highway slab
    if (n.y > 0.5) {
      base = vec3f(0.14, 0.14, 0.16) * (0.88 + 0.25 * vnoise(w.xz * 0.6));
      let ax = abs(i.lp.x); let fade = 1.0 - clamp(lw.x * 3.0 - 0.3, 0.0, 1.0);
      let hp = clamp(lw.x * 0.7, 0.02, 0.6);
      let yel = 1.0 - smoothstep(0.08 - hp, 0.08 + hp, abs(ax - 0.22));
      let wht = 1.0 - smoothstep(0.1 - hp, 0.1 + hp, abs(ax - 5.3));
      base = mix(base, vec3f(0.9, 0.72, 0.2), yel * fade);
      base = mix(base, vec3f(0.85, 0.85, 0.82), wht * fade);
    } else { base = vec3f(0.5, 0.49, 0.47); }
  } else if (mat == 5u) {                        // glass
    let v = normalize(w - u.eye.xyz);
    let fr = 0.15 + 0.85 * pow(1.0 - abs(dot(v, n)), 4.0);
    base = mix(base * 0.4, skyCheap(reflect(v, n)) * 0.7, fr); spec = 1.0;
  } else if (mat == 6u) { base *= 0.72 + 0.5 * hash3(floor(w * 1.7));
  } else if (mat == 7u) {                        // floor tiles
    let t = fract((w.xz + 0.5) / 1.2);
    base *= 1.0 - 0.18 * max(step(t.x, 0.04), step(t.y, 0.04)) * (1.0 - far) ; base *= 0.94 + 0.08 * hash2(floor((w.xz + 0.5) / 1.2));
  } else if (mat == 8u) {                        // runway
    if (n.y > 0.5) {
      let ax = abs(i.lp.x); let az = abs(i.lp.z); let hl = i.size.z * 0.5;
      base = vec3f(0.16, 0.16, 0.17) * (0.9 + 0.2 * vnoise(w.xz * 0.5));
      var m = step(ax, 0.45) * step(0.5, fract(i.lp.z / 30.0)) * step(az, hl - 70.0);
      m = max(m, step(abs(ax - 16.6), 0.35));
      m = max(m, step(hl - 45.0, az) * step(az, hl - 12.0) * step(ax, 14.0) * step(0.45, fract(ax / 1.8)));
      base = mix(base, vec3f(0.88, 0.88, 0.85), m);
    }
  } else if (mat == 9u) { let wf = 1.0 - clamp(max(lw.x, lw.z) * 5.0 - 0.3, 0.0, 1.0); base *= mix(0.92, (0.82 + 0.18 * step(0.08, fract(i.lp.x * 4.0 + 0.5))) * (0.88 + 0.22 * hash2(floor(vec2f(i.lp.x * 4.0, i.lp.z * 0.4)))), wf);
  } else if (mat == 10u) { spec = 0.6;
  } else if (mat == 11u) {                       // fountain water
    let r = length(w.xz - floor(w.xz / 48.0 + 0.5) * 48.0);
    base = vec3f(0.18, 0.45, 0.58) + 0.12 * sin(r * 6.0 - u.eye.w * 4.0); spec = 1.5;
  } else if (mat == 12u) {                       // screens
    emit = i.color * (0.75 + 0.25 * step(0.5, fract(i.lp.y * 12.0))) * (0.9 + 0.1 * sin(u.eye.w * 20.0 + w.x));
    base = vec3f(0.02);
  } else if (mat == 13u) { base *= 0.78 + 0.22 * step(0.5, fract(hc * 2.5));
  } else if (mat == 14u) { base *= 0.75 + 0.35 * vnoise(w.xz * 1.3) + 0.1 * hash2(floor(w.xz * 4.0));
  } else if (mat == 15u) { base *= 0.9 + 0.12 * hash2(floor(w.xz * 9.0));
  } else { base *= 0.95 + 0.07 * vnoise(w.xz * 0.9 + vec2f(w.y * 0.7, 0.0)); }
  return vec4f(shade(base, n, w, emit, spec), 1.0);
}`;


const W_ROUND = W_COMMON + /* wgsl */`
struct VOut { @builtin(position) pos: vec4f, @location(0) lp: vec3f, @location(1) @interpolate(flat) le: vec3f, @location(2) @interpolate(flat) size: vec3f,
  @location(3) @interpolate(flat) ctr: vec3f, @location(4) @interpolate(flat) q: vec4f, @location(5) @interpolate(flat) color: vec3f,
  @location(6) @interpolate(flat) mat: u32, @location(7) @interpolate(flat) shape: u32, @location(8) @interpolate(flat) extra: f32 };
@vertex fn vs(@builtin(vertex_index) vi: u32, @location(0) a: vec4f, @location(1) b: vec4f, @location(2) q: vec4f, @location(3) c: vec4f) -> VOut {
  let le = qrot(vec4f(-q.xyz, q.w), u.eye.xyz - a.xyz);
  var quad = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1));
  let axis = vi / 6u; let s = select(-1.0, 1.0, le[axis] > 0.0);
  var n = vec3f(0); var ea = vec3f(0); var eb = vec3f(0);
  n[axis] = s; ea[(axis + 1u) % 3u] = s; eb[(axis + 2u) % 3u] = 1.0;
  let k = quad[vi % 6u];
  let lp = (n + ea * k.x + eb * k.y) * 0.5 * b.xyz;
  var o: VOut;
  o.pos = u.vp * vec4f(a.xyz + qrot(q, lp), 1.0);
  o.lp = lp; o.le = le; o.size = b.xyz; o.ctr = a.xyz; o.q = q; o.color = c.rgb; o.mat = u32(a.w); o.shape = u32(c.w + 0.5); o.extra = b.w;
  return o;
}
// capsule / cylinder along y, centred, radius r, half-length hh of the straight part → (t, normal)
fn capY(ro: vec3f, rd: vec3f, r: f32, hh: f32) -> vec4f {
  let ba = vec3f(0.0, 2.0 * hh, 0.0); let oa = ro + vec3f(0.0, hh, 0.0);
  let baba = dot(ba, ba); let bard = dot(ba, rd); let baoa = dot(ba, oa);
  let a = baba - bard * bard; var b = baba * dot(rd, oa) - baoa * bard; var c = baba * dot(oa, oa) - baoa * baoa - r * r * baba;
  var h = b * b - a * c;
  var y = select(baba + 1.0, -1.0, rd.y > 0.0);
  if (a > 1e-7) {
    if (h < 0.0) { return vec4f(-1.0); }
    let t = (-b - sqrt(h)) / a; y = baoa + t * bard;
    if (y > 0.0 && y < baba) { let p = ro + rd * t; return vec4f(t, normalize(vec3f(p.x, 0.0, p.z))); }
  }
  let cc = select(vec3f(0.0, hh, 0.0), vec3f(0.0, -hh, 0.0), y <= 0.0);
  let oc = ro - cc;
  b = dot(rd, oc); c = dot(oc, oc) - r * r; h = b * b - c;
  if (h > 0.0) { let t = -b - sqrt(h); return vec4f(t, normalize(ro + rd * t - cc)); }
  return vec4f(-1.0);
}
fn cylY(ro: vec3f, rd: vec3f, r: f32, hh: f32) -> vec4f {
  var best = vec4f(1e9, 0.0, 0.0, 0.0);
  let a = dot(rd.xz, rd.xz); let b = dot(ro.xz, rd.xz); let c = dot(ro.xz, ro.xz) - r * r; let h = b * b - a * c;
  if (h >= 0.0 && a > 1e-7) { let t = (-b - sqrt(h)) / a; let y = ro.y + rd.y * t; if (abs(y) <= hh && t > -0.02) { let p = ro.xz + rd.xz * t; best = vec4f(t, p.x / r, 0.0, p.y / r); } }
  if (abs(rd.y) > 1e-6) {
    let sy = -sign(rd.y); let t = (sy * hh - ro.y) / rd.y; let p = ro.xz + rd.xz * t;
    if (t > -0.02 && dot(p, p) <= r * r && t < best.x) { best = vec4f(t, 0.0, sy, 0.0); }
  }
  return select(vec4f(-1.0), best, best.x < 1e8);
}
struct FOut { @location(0) color: vec4f, @builtin(frag_depth) depth: f32 };
@fragment fn fs(i: VOut) -> FOut {
  let rd = normalize(i.lp - i.le); let ro = i.lp;
  let hs = i.size * 0.5;
  var res = vec4f(-1.0);
  switch (i.shape) {
    case 1u: {
      let o = ro / hs; let d = rd / hs; let a = dot(d, d); let b = dot(o, d); let c = dot(o, o) - 1.0; let h = b * b - a * c;
      if (h >= 0.0) { let t = (-b - sqrt(h)) / a; res = vec4f(t, normalize((ro + rd * t) / (hs * hs))); }
    }
    case 2u: { let r = min(hs.x, hs.z); res = capY(ro, rd, r, max(hs.y - r, 0.0)); }
    case 3u: { let r = min(hs.x, hs.y); let k = capY(ro.xzy, rd.xzy, r, max(hs.z - r, 0.0)); res = vec4f(k.x, k.yzw.xzy); }
    case 4u: { let r = min(hs.y, hs.z); let k = capY(ro.yxz, rd.yxz, r, max(hs.x - r, 0.0)); res = vec4f(k.x, k.yzw.yxz); }
    case 5u: { res = cylY(ro, rd, min(hs.x, hs.z), hs.y); }
    case 6u: { let k = cylY(ro.xzy, rd.xzy, min(hs.x, hs.y), hs.z); res = vec4f(k.x, k.yzw.xzy); }
    case 7u: { let k = cylY(ro.yxz, rd.yxz, min(hs.y, hs.z), hs.x); res = vec4f(k.x, k.yzw.yxz); }
    default: {}
  }
  if (res.x < -0.02) { discard; }
  if (i.mat == 17u || i.mat == 18u) {                 // smoke and dust: see-through by screen-door dither, thickest where you look through the middle of the puff
    let facing = abs(dot(normalize(res.yzw), rd));
    let thr = fract(52.9829189 * fract(dot(i.pos.xy, vec2f(0.06711056, 0.00583715))));
    if (thr > clamp(i.extra * (0.35 + facing * 1.15), 0.0, 1.0)) { discard; }
  }
  let p = ro + rd * res.x;
  let w = i.ctr + qrot(i.q, p);
  let n = normalize(qrot(i.q, res.yzw));
  var base = i.color; var emit = vec3f(0); var spec = 0.0;
  if (i.mat == 6u) { base *= (0.7 + 0.45 * vnoise(w.xz * 1.6 + vec2f(w.y * 1.3, 0.0))) * (0.72 + 0.28 * (n.y * 0.5 + 0.5)); }
  else if (i.mat == 2u) { emit = i.color; base = i.color * 0.3; }
  else if (i.mat == 18u) { emit = i.color; base = vec3f(0.0); }
  else if (i.mat == 5u) { let v = normalize(w - u.eye.xyz); base = mix(base * 0.4, skyCheap(reflect(v, n)) * 0.7, 0.2 + 0.8 * pow(1.0 - abs(dot(v, n)), 4.0)); spec = 1.0; }
  else if (i.mat == 10u) { spec = 0.7; }
  else { spec = 0.12; }
  let clip = u.vp * vec4f(w, 1.0);
  var o: FOut; o.color = vec4f(shade(base, n, w, emit, spec), 1.0); o.depth = clamp(clip.z / clip.w, 0.0, 1.0);
  return o;
}`;

const W_TERRAIN = W_COMMON + /* wgsl */`
struct VOut { @builtin(position) pos: vec4f, @location(0) w: vec3f, @location(1) n: vec3f };
@vertex fn vs(@location(0) p: vec3f, @location(1) n: vec3f) -> VOut {
  var o: VOut; o.w = p; o.n = n; o.pos = u.vp * vec4f(p, 1.0); return o;
}
@fragment fn fs(i: VOut) -> @location(0) vec4f {
  let n = normalize(i.n); let w = i.w; let h = w.y;
  let detail = vnoise(w.xz * 0.45) * 0.6 + vnoise(w.xz * 2.1) * 0.4;
  let big = vnoise(w.xz * 0.004) ;
  var c = mix(vec3f(0.27, 0.43, 0.17), vec3f(0.42, 0.47, 0.2), big);
  c = mix(c, vec3f(0.5, 0.46, 0.26), smoothstep(0.62, 0.85, vnoise(w.xz * 0.012)) * 0.6);
  c *= 0.82 + 0.3 * detail;
  let rock = smoothstep(0.84, 0.74, n.y);
  c = mix(c, vec3f(0.44, 0.41, 0.37) * (0.8 + 0.35 * detail), rock);
  let sand = smoothstep(3.2 + detail * 1.6, 1.6, h);
  c = mix(c, vec3f(0.78, 0.71, 0.53) * (0.9 + 0.15 * detail), sand);
  c = mix(c, vec3f(0.52, 0.47, 0.35), smoothstep(0.0, -2.0, h));          // wet sand under the waves
  c = mix(c, vec3f(0.95, 0.96, 0.98), smoothstep(205.0, 225.0, h + detail * 12.0) * smoothstep(0.7, 0.85, n.y));
  return vec4f(shade(c, n, w, vec3f(0), 0.0), 1.0);
}`;

const W_SKIN = W_COMMON + /* wgsl */`
struct VOut { @builtin(position) pos: vec4f, @location(0) w: vec3f, @location(1) n: vec3f, @location(2) c: vec3f };
@vertex fn vs(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) c: vec3f) -> VOut {
  var o: VOut; o.w = p; o.n = n; o.c = c; o.pos = u.vp * vec4f(p, 1.0); return o;
}
@fragment fn fs(i: VOut) -> @location(0) vec4f {
  let n = normalize(i.n);
  let v = normalize(u.eye.xyz - i.w);
  let rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.0) * 0.06;
  return vec4f(shade(i.c + vec3f(rim), n, i.w, vec3f(0), 0.1), 1.0);
}`;

const W_WATER = W_COMMON + /* wgsl */`
struct VOut { @builtin(position) pos: vec4f, @location(0) w: vec3f, @location(1) base: vec2f, @location(2) depth: f32, @location(3) wh: f32 };
fn seabed(p: vec2f) -> f32 { return textureSampleLevel(bathyTex, samp, (p + ${f(BHALF)}) / ${f(BHALF * 2)}, 0.0).r * 40.0; }
@vertex fn vs(@location(0) g: vec3f) -> VOut {
  let c = floor(u.eye.xz / 4.0) * 4.0;
  var base = c + g.xy * g.z;
  // far from the island (wx.z = 1) the sea is laid out round the camera on the sphere; near it, on the island's plane, curving away past 3.5 km
  var dv = vec3f(0.0, 1.0, 0.0);
  if (u.wx.z > 0.5) {
    let upL = normalize(u.eye.xyz - PC);
    var exv = cross(vec3f(0.0, 0.0, -1.0), upL); let exl = length(exv); if (exl < 0.0001) { exv = vec3f(1.0, 0.0, 0.0); } else { exv = exv / exl; }
    let nor = cross(upL, exv);
    dv = normalize(upL * PR + exv * (g.x * g.z) - nor * (g.y * g.z));
    base = (PC + dv * PR).xz;
  }
  let depth = seabed(base);
  let att = clamp(depth / 7.0, 0.12, 1.0);
  var p = vec3f(base.x, 0.0, base.y);
  let fade = clamp(1.6 - g.z / 2500.0, 0.0, 1.0);
  for (var k = 0; k < 4; k++) {
    let W = WAVES[k];
    let ph = dot(W.xy, base) * W.z - OMEGA[k] * u.eye.w;
    let a = W.w * att * fade * u.wx.x;
    p.y += a * sin(ph);
    p.x -= W.x * a * 1.1 * cos(ph); p.z -= W.y * a * 1.1 * cos(ph);
  }
  let dyw = p.y; let dxz = vec2f(p.x - base.x, p.z - base.y);
  if (u.wx.z > 0.5) { p = PC + dv * (PR + dyw); p.x += dxz.x; p.z += dxz.y; }
  else if (length(base) > 3500.0) {
    let dd = length(base); let a = atan(dd / PR); let A0 = 4000.0 / PR; let A1 = 12000.0 / PR;
    var lf = 0.0; if (a < A1) { lf = (1.0 / cos(a) - 1.0) * PR * (1.0 - smoothstep(A0, A1, a)); }
    p = PC + normalize(vec3f(base.x, PR, base.y)) * (PR + lf + dyw); p.x += dxz.x; p.z += dxz.y;
  }
  var o: VOut; o.w = p; o.base = base; o.depth = depth; o.wh = dyw; o.pos = u.vp * vec4f(p, 1.0); return o;
}
@fragment fn fs(i: VOut) -> @location(0) vec4f {
  let w = i.w; let d = distance(u.eye.xyz, w); let t = u.eye.w;
  let att = clamp(i.depth / 7.0, 0.12, 1.0);
  var g = vec2f(0);
  for (var k = 0; k < 4; k++) {
    let W = WAVES[k];
    let ph = dot(W.xy, i.base) * W.z - OMEGA[k] * t;
    g += W.xy * (W.w * att * u.wx.x * W.z * cos(ph)) * clamp(2.0 - d * W.z / 150.0, 0.0, 1.0);
  }
  let rf = exp(-d * 0.006);
  let b = i.base;
  g += vec2f(cos(b.x * 0.9 + b.y * 0.4 - t * 2.6), cos(b.y * 1.1 - b.x * 0.3 - t * 2.2)) * 0.06 * rf;
  g += vec2f(cos(b.x * 2.3 - b.y * 1.7 + t * 3.7), cos(b.y * 2.9 + b.x * 1.3 - t * 3.1)) * 0.035 * rf;
  let upf = normalize(w - PC);                                  // the sea's own up (round planet), east and north from it
  var exf = cross(vec3f(0.0, 0.0, -1.0), upf); let exl = length(exf); if (exl < 0.0001) { exf = vec3f(1.0, 0.0, 0.0); } else { exf = exf / exl; }
  let nrf = cross(upf, exf);
  let n = normalize(upf - exf * g.x + nrf * g.y);
  let v = normalize(u.eye.xyz - w);
  let cosv = max(dot(n, v), 0.0);
  let fr = 0.02 + 0.98 * pow(1.0 - cosv, 5.0);
  var r = reflect(-v, n); let rd = dot(r, upf); if (rd < 0.0) { r = r - 2.0 * rd * upf; }
  let refl = skyColor(r);
  let shallow = exp(-i.depth / 5.0);
  var body = mix(vec3f(0.02, 0.1, 0.17), vec3f(0.06, 0.36, 0.4), shallow);
  body = mix(body, vec3f(0.42, 0.55, 0.45), exp(-i.depth / 1.2) * 0.7);
  body *= (0.55 + 0.45 * max(dot(n, sunDir()), 0.0)) * (1.0 - u.prm.y * 0.85) * (1.0 - u.prm.z * 0.3);
  var col = mix(body, refl, fr);
  let h = normalize(v + sunDir());
  col += u.ext.rgb * pow(max(dot(n, h), 0.0), 380.0) * 4.0 * (1.0 - u.prm.z * 0.8);
  let foam = smoothstep(0.6, 0.1, i.depth) * (0.4 + 0.4 * sin(t * 1.7 + (b.x + b.y) * 0.25)) * (0.5 + vnoise(b * 0.3 + t * 0.2));
  let crest = smoothstep(0.42, 0.62, i.wh) * 0.35;
  col = mix(col, vec3f(0.92, 0.95, 0.95), clamp(foam * 0.7 + crest * vnoise(b * 0.8 + t * 0.3), 0.0, 0.85));
  return vec4f(fogged(col, w), 1.0);
}`;

const W_SKY = W_COMMON + /* wgsl */`
struct VOut { @builtin(position) pos: vec4f, @location(0) ndc: vec2f };
@vertex fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u)) * 2.0 - 1.0;
  return VOut(vec4f(p, 0.0, 1.0), p);
}
@fragment fn fs(i: VOut) -> @location(0) vec4f {
  let d = normalize(u.camF.xyz + u.camR.xyz * i.ndc.x + u.camU.xyz * i.ndc.y);
  return vec4f(skyColor(d), 1.0);
}`;

const W_SHADOW = W_COMMON + /* wgsl */`
struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) a: f32 };
@vertex fn vs(@builtin(vertex_index) vi: u32, @location(0) p: vec4f, @location(1) s: vec4f) -> VOut {
  var quad = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1));
  let k = quad[vi]; let c = cos(p.w); let sn = sin(p.w);
  let l = vec2f(k.x * s.x, k.y * s.y);
  let wp = vec3f(p.x + l.x * c + l.y * sn, p.y + 0.07, p.z - l.x * sn + l.y * c);
  var o: VOut; o.pos = u.vp * vec4f(wp, 1.0); o.uv = k; o.a = s.z; return o;
}
@fragment fn fs(i: VOut) -> @location(0) vec4f {
  let d = dot(i.uv, i.uv); if (d > 1.0) { discard; }
  let a = (1.0 - d) * (1.0 - d) * i.a;
  return vec4f(0.0, 0.0, 0.0, a);
}`;

// ════════════════════════════════ GLSL ES 3.0 ════════════════════════════════
const G_HEAD = `#version 300 es
precision highp float; precision highp int;
layout(std140) uniform U { mat4 vp; vec4 eye; vec4 sun; vec4 fog; vec4 prm; vec4 camR; vec4 camU; vec4 camF; vec4 ext; vec4 wx; };
uniform sampler2D bathyTex;
`;
const G_COMMON = G_HEAD + `
const vec4 WAVES[4] = vec4[4](${WAVE_GLSL});
const float OMEGA[4] = float[4](${OMEGA_WGSL});
const float PR = ${f(PR_)}; const vec3 PC = vec3(0.0, ${f(CENTRE[1])}, 0.0); const vec3 MC = vec3(${MOON.pos.map(f).join(', ')}); const float MR = ${f(MR_)};
float hash2(vec2 q) { vec3 p3 = fract(vec3(q.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash3(vec3 q) { vec3 p3 = fract(q * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float dashA(float v, float px) { float f = fract(v); return smoothstep(0.5 - px, 0.5 + px, f) * (1.0 - smoothstep(1.0 - px * 2.0, 1.0, f)); }
float vnoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y); }
vec3 sunDir() { return sun.xyz; }
vec3 horizon(vec3 d) { float s = max(dot(d, sunDir()), 0.0); return fog.rgb + vec3(1.0, 0.72, 0.42) * pow(s, 6.0) * 0.35 * (1.0 - prm.z) * (1.0 - prm.y); }
vec3 skyColor(vec3 d) {
  vec3 oc = eye.xyz - PC; float rc = length(oc); vec3 upL = oc / rc;
  float sp = smoothstep(16000.0, 90000.0, rc - PR);
  vec3 exv = cross(vec3(0.0, 0.0, -1.0), upL); float exl = length(exv); if (exl < 0.0001) { exv = vec3(1.0, 0.0, 0.0); } else { exv = exv / exl; }
  vec3 nor = cross(upL, exv); vec3 dl = vec3(dot(d, exv), dot(d, upL), -dot(d, nor));
  float h = clamp(dl.y, 0.0, 1.0); float night = max(prm.y, sp); float cloud = prm.z * (1.0 - sp);
  vec3 zen = mix(mix(vec3(0.18, 0.38, 0.72), vec3(0.42, 0.45, 0.5), cloud), vec3(0.008, 0.014, 0.04), night);
  vec3 c = mix(horizon(d) * (1.0 - sp), zen, pow(h, 0.5));
  float s = max(dot(d, sunDir()), 0.0);
  c += ext.rgb * (pow(s, 900.0) * 6.0 + pow(s, 40.0) * 0.16 * (1.0 - sp)) * (1.0 - cloud) * (1.0 - cloud);
  if (dl.y > 0.01) {
    vec2 uv = dl.xz / (dl.y + 0.08) * 0.9 + vec2(eye.w * 0.004, eye.w * 0.0015) * (1.0 + wx.y * 3.0);
    c += vec3(step(0.9965, hash2(floor(dl.xz / (dl.y + 0.3) * 260.0))) * night * (1.0 - cloud) * smoothstep(0.05, 0.3, dl.y));
    float n = vnoise(uv * 1.3) * 0.55 + vnoise(uv * 2.9 + 7.0) * 0.3 + vnoise(uv * 6.1 - 3.0) * 0.15;
    float cov = smoothstep(0.52 - cloud * 0.5, 0.78 - cloud * 0.3, n) * smoothstep(0.01, 0.2, dl.y) * (1.0 - sp);
    vec3 lit = mix(vec3(1.0, 0.97, 0.92) * (0.85 + 0.25 * s), vec3(0.36, 0.38, 0.42), cloud * 0.55 + wx.y * 0.35) * mix(vec3(1.0), ext.rgb * 0.7 + 0.2, 0.5) * (1.0 - night * 0.88) + ext.w * 0.8;
    c = mix(c, lit, cov * (0.85 + cloud * 0.15));
  }
  if (sp > 0.02) {
    c += vec3(step(0.9975, hash3(floor(d * 320.0)))) * sp;
    float b = dot(oc, d);
    if (b < 0.0) {
      float closest = sqrt(max(rc * rc - b * b, 0.0)); float gl = exp(-max(closest - PR, 0.0) / 8000.0);
      float lit = smoothstep(-0.25, 0.45, dot(normalize(oc + d * (-b)), sunDir()));
      c += vec3(0.22, 0.5, 1.0) * gl * (0.15 + 0.85 * lit) * 1.5 * smoothstep(0.02, 0.4, sp);
    }
  }
  vec3 mc = MC - eye.xyz; float mb = dot(mc, d);
  if (mb > 0.0) {
    float d2 = dot(mc, mc) - mb * mb;
    if (d2 < MR * MR) {
      float t = mb - sqrt(MR * MR - d2); vec3 nm = normalize(d * t - mc);
      vec3 pm = d * t - mc; float near = 1.0 - smoothstep(4000.0, 60000.0, t);
      float g1 = vnoise(pm.xz * 0.0006 + pm.y * 0.00037); float g2 = vnoise(pm.xz * 0.004 + pm.y * 0.0026); float g3 = vnoise(pm.xz * 0.03 + pm.y * 0.02); float g4 = vnoise(pm.xz * 0.2 + pm.y * 0.14);
      float cr = (1.0 - smoothstep(0.0, 0.12, abs(g2 - 0.5))) * 0.35;
      nm = normalize(nm + near * vec3(g3 - 0.5, 0.0, g4 - 0.5) * 0.35);
      float lt = max(dot(nm, sunDir()), 0.0);
      float tex = (0.78 + 0.3 * vnoise(nm.xz * 14.0 + nm.y * 9.0) + 0.15 * vnoise(nm.xz * 40.0 + nm.y * 25.0)) * (1.0 - near * (cr + 0.25 * abs(g1 - 0.5) + 0.3 * g3));
      c = mix(c, vec3(0.74, 0.73, 0.7) * tex * (0.03 + lt), 0.5 + 0.5 * night);
    }
  }
  return c;
}
vec3 skyCheap(vec3 d) { return mix(horizon(d), mix(mix(vec3(0.18, 0.38, 0.72), vec3(0.42, 0.45, 0.5), prm.z), vec3(0.008, 0.014, 0.04), prm.y), sqrt(clamp(d.y, 0.0, 1.0))); }
vec3 fogged(vec3 c, vec3 w) { vec3 v = w - eye.xyz; float d = length(v); float k = d * fog.w; return mix(c, horizon(v / max(d, 0.001)), clamp(1.0 - exp(-k * k), 0.0, 1.0)); }
vec3 shade(vec3 base, vec3 n, vec3 w, vec3 emit, float spec) {
  if (sun.w > 0.5) {
    float top = max(n.y, 0.0); float side = 1.0 - abs(n.y);
    vec3 c = base * (vec3(0.42, 0.4, 0.38) + vec3(0.62, 0.58, 0.5) * top + vec3(0.2, 0.2, 0.22) * side * (0.6 + 0.4 * sin(w.x * 0.3))) + emit;
    return mix(c, vec3(0.12, 0.11, 0.1), clamp(length(w - eye.xyz) / 90.0, 0.0, 0.6));
  }
  vec3 l = sunDir(); float sn = max(dot(n, l), 0.0);
  float wet = prm.w * smoothstep(0.4, 0.9, n.y);
  vec3 b = base * (1.0 - wet * 0.35);
  vec3 amb = mix(vec3(0.3, 0.27, 0.25), vec3(0.42, 0.5, 0.66), n.y * 0.5 + 0.5) * (1.0 - prm.y * 0.84) * (1.0 - prm.z * 0.2) + ext.w * 0.7;
  vec3 c = b * (amb + ext.rgb * sn) + emit;
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(lum), c, 1.14);
  c = clamp(c, vec3(0.0), vec3(1.6)); c = mix(c, c * c * (3.0 - 2.0 * min(c, vec3(1.0))), 0.22);
  c = c / (1.0 + c * 0.1) * 1.08;
  float sp = spec + wet * 0.8;
  if (sp > 0.0) { vec3 v = normalize(eye.xyz - w); vec3 h = normalize(v + l); c += ext.rgb * pow(max(dot(n, h), 0.0), 60.0) * sp * sn; }
  return fogged(c, w);
}
vec3 qrot(vec4 q, vec3 v) { vec3 t = 2.0 * cross(q.xyz, v); return v + q.w * t + cross(q.xyz, t); }
`;

const G_BOX_VS = G_COMMON + `
layout(location=0) in vec4 a; layout(location=1) in vec4 b; layout(location=2) in vec4 q; layout(location=3) in vec4 c;
out vec3 vw; out vec3 vn; out vec3 vcolor; out vec3 vlp; out vec3 vsize; flat out uint vmat; flat out uint vface; flat out float vextra; flat out vec4 vq;
const vec2 QUAD[6] = vec2[6](vec2(-1, -1), vec2(1, -1), vec2(1, 1), vec2(-1, -1), vec2(1, 1), vec2(-1, 1));
void main() {
  vec3 le = qrot(vec4(-q.xyz, q.w), eye.xyz - a.xyz);
  int vi = gl_VertexID; int axis = vi / 6;
  float s = le[axis] > 0.0 ? 1.0 : -1.0;
  vec3 n = vec3(0); vec3 ea = vec3(0); vec3 eb = vec3(0);
  n[axis] = s; ea[(axis + 1) % 3] = s; eb[(axis + 2) % 3] = 1.0;
  vec2 k = QUAD[vi % 6];
  vec3 lp = (n + ea * k.x + eb * k.y) * 0.5 * b.xyz;
  vw = a.xyz + qrot(q, lp); vn = qrot(q, n);
  gl_Position = vp * vec4(vw, 1.0);
  vcolor = c.rgb; vlp = lp; vsize = b.xyz; vmat = uint(a.w); vface = uint(axis * 2 + (s > 0.0 ? 1 : 0)); vextra = b.w; vq = q;
}`;
const G_BOX_FS = G_COMMON + `
in vec3 vw; in vec3 vn; in vec3 vcolor; in vec3 vlp; in vec3 vsize; flat in uint vmat; flat in uint vface; flat in float vextra; flat in vec4 vq;
out vec4 outColor;
float windows(vec2 cell, vec2 fw, float x0, float x1, float y0, float y1) {
  vec2 f = fract(cell);
  float wx = smoothstep(x0 - fw.x, x0 + fw.x, f.x) - smoothstep(x1 - fw.x, x1 + fw.x, f.x);
  float wy = smoothstep(y0 - fw.y, y0 + fw.y, f.y) - smoothstep(y1 - fw.y, y1 + fw.y, f.y);
  return wx * wy;
}
void main() {
  vec3 base = vcolor; vec3 emit = vec3(0); float spec = 0.0;
  vec3 n = normalize(vn); vec3 w = vw; uint mat = vmat;
  bool flat_ = mat == 3u || mat == 4u || mat == 7u || mat == 8u || mat == 11u || mat == 12u || mat == 14u || mat >= 16u;
  if (!flat_) {
    vec3 hs = vsize * 0.5; vec3 e = hs - abs(vlp);
    float bw = (mat != 1u && vextra > 0.0) ? vextra : clamp(min(min(vsize.x, vsize.y), vsize.z) * 0.06, 0.015, 0.25);
    uint ax = vface / 2u;
    vec3 fa = vec3(ax == 0u ? 1.0 : 0.0, ax == 1u ? 1.0 : 0.0, ax == 2u ? 1.0 : 0.0);
    vec3 nl = fa * ((vface & 1u) == 1u ? 1.0 : -1.0) + (1.0 - clamp(e / bw, vec3(0), vec3(1))) * sign(vlp) * (1.0 - fa) * 0.85;
    n = normalize(qrot(vq, nl));
  }
  float hc = abs(n.x) > 0.5 ? w.z : w.x;
  vec2 cell = vec2(hc / 3.0, w.y / 3.0);
  vec2 fw = fwidth(cell); vec2 gw = fwidth(w.xz); vec3 lw = fwidth(vlp);
  float far = clamp((max(fw.x, fw.y) - 0.12) * 3.0, 0.0, 1.0);
  bool facade = mat == 1u;
  if (mat >= 16u) facade = (((mat - 16u) >> vface) & 1u) == 1u;
  uint style = uint(vextra + 0.5);
  if (facade) {
    if (abs(n.y) < 0.5) {
      vec2 id = floor(cell) + vec2(abs(n.x) > 0.5 ? 37.0 : 0.0, 0.0);
      float r = hash2(id); float win = 0.0;
      if (style == 0u) win = windows(cell, fw, 0.06, 0.94, 0.14, 0.9);
      else if (style == 1u) { win = windows(cell, fw, 0.28, 0.72, 0.3, 0.82); float sill = windows(cell, fw, 0.24, 0.76, 0.24, 0.3); base *= 1.0 - sill * 0.25; }
      else if (style == 2u) { win = windows(cell, fw, 0.2, 0.8, 0.62, 0.86) * step(0.5, fract(cell.x * 0.25)); base *= 0.9 + 0.1 * step(0.5, fract(hc * 2.0)); }
      else { win = windows(cell, fw, 0.4, 0.6, 0.4, 0.7) * step(0.66, fract(cell.x / 3.0)); base = mix(base, vec3(0.78, 0.16, 0.13), step(0.5, fract(w.y / 6.0))); }
      win = mix(win, style >= 1u ? 0.25 : 0.45, far);
      vec3 v = normalize(w - eye.xyz);
      vec3 glass = mix(vec3(0.05, 0.08, 0.12), skyCheap(reflect(v, n)) * 0.55, 0.45 + 0.3 * r);
      base = mix(base, glass, win);
      emit = vec3(1.0, 0.72, 0.4) * win * step(0.9 - prm.y * 0.42, r) * mix(1.0 - far, 0.7, prm.y) * (0.35 + prm.y * 1.3);
      spec = win * 0.8;
      if (mat == 1u) base *= 0.68 + 0.32 * smoothstep(0.0, 3.0, vlp.y + vsize.y * 0.5);
    } else base *= 0.55 + 0.1 * hash2(floor(w.xz * 2.0));
  } else if (mat >= 16u) {
    vec3 p = floor(w * 2.5);
    base = mix(vec3(0.36, 0.33, 0.31), vcolor * 0.55, 0.3) * (0.75 + hash3(p) * 0.4);
    if (abs(fract(w.y / 3.0) - 0.5) < 0.05) base *= vec3(0.7, 0.5, 0.4);
  } else if (mat == 2u) { emit = vcolor; base = vcolor * 0.3;
  } else if (mat == 3u) {
    if (n.y > 0.5) {
      vec2 g = w.xz - floor(w.xz / 48.0) * 48.0;
      float dx = min(g.x, 48.0 - g.x); float dz = min(g.y, 48.0 - g.y);
      float fade = 1.0 - clamp(max(gw.x, gw.y) * 2.0 - 0.4, 0.0, 1.0);
      if (dx < 5.0 || dz < 5.0) {
        base = vec3(0.13, 0.135, 0.15) * (0.85 + 0.3 * vnoise(w.xz * 0.7)) * (0.88 + 0.24 * vnoise(w.xz * 0.11));
        float lm = dz >= 5.0 ? dx : dz; float strip = float((dx < 5.0) != (dz < 5.0));
        base *= 1.0 - 0.16 * strip * fade * ((1.0 - smoothstep(0.0, 0.4, abs(lm - 1.7))) + (1.0 - smoothstep(0.0, 0.4, abs(lm - 3.1))));
        float mark = 0.0; float yel = 0.0;
        float px = clamp(max(gw.x, gw.y) * 0.7, 0.02, 0.6);
        if (dx < 5.0 && dz >= 9.0) { yel = (1.0 - smoothstep(0.13 - px, 0.13 + px, dx)) * dashA(w.z / 6.0, px / 6.0); mark = smoothstep(4.55 - px, 4.55 + px, dx) * (1.0 - smoothstep(4.7 - px, 4.7 + px, dx)); }
        if (dz < 5.0 && dx >= 9.0) { yel = max(yel, (1.0 - smoothstep(0.13 - px, 0.13 + px, dz)) * dashA(w.x / 6.0, px / 6.0)); mark = max(mark, smoothstep(4.55 - px, 4.55 + px, dz) * (1.0 - smoothstep(4.7 - px, 4.7 + px, dz))); }
        if (dx < 5.0 && dz >= 5.4 && dz < 8.6) mark = max(mark, dashA(w.x * 0.9, px * 0.9) * (1.0 - smoothstep(4.2 - px, 4.2 + px, dx)));
        if (dz < 5.0 && dx >= 5.4 && dx < 8.6) mark = max(mark, dashA(w.z * 0.9, px * 0.9) * (1.0 - smoothstep(4.2 - px, 4.2 + px, dz)));
        base = mix(base, vec3(0.85, 0.85, 0.82), mark * fade);
        base = mix(base, vec3(0.9, 0.72, 0.2), yel * fade);
      } else if (dx < 9.0 || dz < 9.0) {
        vec2 t = fract(w.xz / 1.5);
        float grout = max(step(t.x, 0.05), step(t.y, 0.05)) * fade;
        base = vec3(0.6, 0.59, 0.56) * (1.0 - grout * 0.15) * (0.92 + 0.1 * hash2(floor(w.xz / 1.5)));
        if (min(dx, dz) < 5.35) base = vec3(0.72, 0.71, 0.68);
      } else base = vec3(0.5, 0.49, 0.47) * (0.9 + 0.1 * hash2(floor(w.xz / 3.0)));
    } else base = vec3(0.45, 0.44, 0.42);
  } else if (mat == 4u) {
    if (n.y > 0.5) {
      base = vec3(0.14, 0.14, 0.16) * (0.88 + 0.25 * vnoise(w.xz * 0.6));
      float ax = abs(vlp.x); float fade = 1.0 - clamp(lw.x * 3.0 - 0.3, 0.0, 1.0);
      base = mix(base, vec3(0.9, 0.72, 0.2), (1.0 - smoothstep(0.08 - clamp(lw.x * 0.7, 0.02, 0.6), 0.08 + clamp(lw.x * 0.7, 0.02, 0.6), abs(ax - 0.22))) * fade);
      base = mix(base, vec3(0.85, 0.85, 0.82), (1.0 - smoothstep(0.1 - clamp(lw.x * 0.7, 0.02, 0.6), 0.1 + clamp(lw.x * 0.7, 0.02, 0.6), abs(ax - 5.3))) * fade);
    } else base = vec3(0.5, 0.49, 0.47);
  } else if (mat == 5u) {
    vec3 v = normalize(w - eye.xyz);
    float fr = 0.15 + 0.85 * pow(1.0 - abs(dot(v, n)), 4.0);
    base = mix(base * 0.4, skyCheap(reflect(v, n)) * 0.7, fr); spec = 1.0;
  } else if (mat == 6u) { base *= 0.72 + 0.5 * hash3(floor(w * 1.7));
  } else if (mat == 7u) {
    vec2 t = fract((w.xz + 0.5) / 1.2);
    base *= 1.0 - 0.18 * max(step(t.x, 0.04), step(t.y, 0.04)) * (1.0 - far); base *= 0.94 + 0.08 * hash2(floor((w.xz + 0.5) / 1.2));
  } else if (mat == 8u) {
    if (n.y > 0.5) {
      float ax = abs(vlp.x); float az = abs(vlp.z); float hl = vsize.z * 0.5;
      base = vec3(0.16, 0.16, 0.17) * (0.9 + 0.2 * vnoise(w.xz * 0.5));
      float m = step(ax, 0.45) * step(0.5, fract(vlp.z / 30.0)) * step(az, hl - 70.0);
      m = max(m, step(abs(ax - 16.6), 0.35));
      m = max(m, step(hl - 45.0, az) * step(az, hl - 12.0) * step(ax, 14.0) * step(0.45, fract(ax / 1.8)));
      base = mix(base, vec3(0.88, 0.88, 0.85), m);
    }
  } else if (mat == 9u) { float wf = 1.0 - clamp(max(lw.x, lw.z) * 5.0 - 0.3, 0.0, 1.0); base *= mix(0.92, (0.82 + 0.18 * step(0.08, fract(vlp.x * 4.0 + 0.5))) * (0.88 + 0.22 * hash2(floor(vec2(vlp.x * 4.0, vlp.z * 0.4)))), wf);
  } else if (mat == 10u) { spec = 0.6;
  } else if (mat == 11u) {
    float r = length(w.xz - floor(w.xz / 48.0 + 0.5) * 48.0);
    base = vec3(0.18, 0.45, 0.58) + 0.12 * sin(r * 6.0 - eye.w * 4.0); spec = 1.5;
  } else if (mat == 12u) {
    emit = vcolor * (0.75 + 0.25 * step(0.5, fract(vlp.y * 12.0))) * (0.9 + 0.1 * sin(eye.w * 20.0 + w.x)); base = vec3(0.02);
  } else if (mat == 13u) { base *= 0.78 + 0.22 * step(0.5, fract(hc * 2.5));
  } else if (mat == 14u) { base *= 0.75 + 0.35 * vnoise(w.xz * 1.3) + 0.1 * hash2(floor(w.xz * 4.0));
  } else if (mat == 15u) { base *= 0.9 + 0.12 * hash2(floor(w.xz * 9.0));
  } else base *= 0.95 + 0.07 * vnoise(w.xz * 0.9 + vec2(w.y * 0.7, 0.0));
  outColor = vec4(shade(base, n, w, emit, spec), 1.0);
}`;


const G_ROUND_VS = G_COMMON + `
layout(location=0) in vec4 a; layout(location=1) in vec4 b; layout(location=2) in vec4 q; layout(location=3) in vec4 c;
out vec3 vlp; flat out vec3 vle; flat out vec3 vsize; flat out vec3 vctr; flat out vec4 vq; flat out vec3 vcolor; flat out uint vmat; flat out uint vshape; flat out float vextra;
const vec2 QUAD[6] = vec2[6](vec2(-1, -1), vec2(1, -1), vec2(1, 1), vec2(-1, -1), vec2(1, 1), vec2(-1, 1));
void main() {
  vec3 le = qrot(vec4(-q.xyz, q.w), eye.xyz - a.xyz);
  int vi = gl_VertexID; int axis = vi / 6;
  float s = le[axis] > 0.0 ? 1.0 : -1.0;
  vec3 n = vec3(0); vec3 ea = vec3(0); vec3 eb = vec3(0);
  n[axis] = s; ea[(axis + 1) % 3] = s; eb[(axis + 2) % 3] = 1.0;
  vec2 k = QUAD[vi % 6];
  vec3 lp = (n + ea * k.x + eb * k.y) * 0.5 * b.xyz;
  gl_Position = vp * vec4(a.xyz + qrot(q, lp), 1.0);
  vlp = lp; vle = le; vsize = b.xyz; vctr = a.xyz; vq = q; vcolor = c.rgb; vmat = uint(a.w); vshape = uint(c.w + 0.5); vextra = b.w;
}`;
const G_ROUND_FS = G_COMMON + `
in vec3 vlp; flat in vec3 vle; flat in vec3 vsize; flat in vec3 vctr; flat in vec4 vq; flat in vec3 vcolor; flat in uint vmat; flat in uint vshape; flat in float vextra;
out vec4 outColor;
vec4 capY(vec3 ro, vec3 rd, float r, float hh) {
  vec3 ba = vec3(0.0, 2.0 * hh, 0.0); vec3 oa = ro + vec3(0.0, hh, 0.0);
  float baba = dot(ba, ba); float bard = dot(ba, rd); float baoa = dot(ba, oa);
  float a = baba - bard * bard; float b = baba * dot(rd, oa) - baoa * bard; float c = baba * dot(oa, oa) - baoa * baoa - r * r * baba;
  float h = b * b - a * c; float y = rd.y > 0.0 ? -1.0 : baba + 1.0;
  if (a > 1e-7) {
    if (h < 0.0) return vec4(-1.0);
    float t = (-b - sqrt(h)) / a; y = baoa + t * bard;
    if (y > 0.0 && y < baba) { vec3 p = ro + rd * t; return vec4(t, normalize(vec3(p.x, 0.0, p.z))); }
  }
  vec3 cc = y <= 0.0 ? vec3(0.0, -hh, 0.0) : vec3(0.0, hh, 0.0);
  vec3 oc = ro - cc;
  b = dot(rd, oc); c = dot(oc, oc) - r * r; h = b * b - c;
  if (h > 0.0) { float t = -b - sqrt(h); return vec4(t, normalize(ro + rd * t - cc)); }
  return vec4(-1.0);
}
vec4 cylY(vec3 ro, vec3 rd, float r, float hh) {
  vec4 best = vec4(1e9, 0.0, 0.0, 0.0);
  float a = dot(rd.xz, rd.xz); float b = dot(ro.xz, rd.xz); float c = dot(ro.xz, ro.xz) - r * r; float h = b * b - a * c;
  if (h >= 0.0 && a > 1e-7) { float t = (-b - sqrt(h)) / a; float y = ro.y + rd.y * t; if (abs(y) <= hh && t > -0.02) { vec2 p = ro.xz + rd.xz * t; best = vec4(t, p.x / r, 0.0, p.y / r); } }
  if (abs(rd.y) > 1e-6) {
    float sy = -sign(rd.y); float t = (sy * hh - ro.y) / rd.y; vec2 p = ro.xz + rd.xz * t;
    if (t > -0.02 && dot(p, p) <= r * r && t < best.x) best = vec4(t, 0.0, sy, 0.0);
  }
  return best.x < 1e8 ? best : vec4(-1.0);
}
void main() {
  vec3 rd = normalize(vlp - vle); vec3 ro = vlp; vec3 hs = vsize * 0.5;
  vec4 res = vec4(-1.0);
  if (vshape == 1u) {
    vec3 o = ro / hs; vec3 d = rd / hs; float a = dot(d, d); float b = dot(o, d); float c = dot(o, o) - 1.0; float h = b * b - a * c;
    if (h >= 0.0) { float t = (-b - sqrt(h)) / a; res = vec4(t, normalize((ro + rd * t) / (hs * hs))); }
  } else if (vshape == 2u) { float r = min(hs.x, hs.z); res = capY(ro, rd, r, max(hs.y - r, 0.0)); }
  else if (vshape == 3u) { float r = min(hs.x, hs.y); vec4 k = capY(ro.xzy, rd.xzy, r, max(hs.z - r, 0.0)); res = vec4(k.x, k.yzw.xzy); }
  else if (vshape == 4u) { float r = min(hs.y, hs.z); vec4 k = capY(ro.yxz, rd.yxz, r, max(hs.x - r, 0.0)); res = vec4(k.x, k.yzw.yxz); }
  else if (vshape == 5u) res = cylY(ro, rd, min(hs.x, hs.z), hs.y);
  else if (vshape == 6u) { vec4 k = cylY(ro.xzy, rd.xzy, min(hs.x, hs.y), hs.z); res = vec4(k.x, k.yzw.xzy); }
  else if (vshape == 7u) { vec4 k = cylY(ro.yxz, rd.yxz, min(hs.y, hs.z), hs.x); res = vec4(k.x, k.yzw.yxz); }
  if (res.x < -0.02) discard;
  if (vmat == 17u || vmat == 18u) {
    float facing = abs(dot(normalize(res.yzw), rd));
    float thr = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (thr > clamp(vextra * (0.35 + facing * 1.15), 0.0, 1.0)) discard;
  }
  vec3 p = ro + rd * res.x;
  vec3 w = vctr + qrot(vq, p);
  vec3 n = normalize(qrot(vq, res.yzw));
  vec3 base = vcolor; vec3 emit = vec3(0); float spec = 0.0;
  if (vmat == 6u) base *= (0.7 + 0.45 * vnoise(w.xz * 1.6 + vec2(w.y * 1.3, 0.0))) * (0.72 + 0.28 * (n.y * 0.5 + 0.5));
  else if (vmat == 2u) { emit = vcolor; base = vcolor * 0.3; }
  else if (vmat == 18u) { emit = vcolor; base = vec3(0.0); }
  else if (vmat == 5u) { vec3 v = normalize(w - eye.xyz); base = mix(base * 0.4, skyCheap(reflect(v, n)) * 0.7, 0.2 + 0.8 * pow(1.0 - abs(dot(v, n)), 4.0)); spec = 1.0; }
  else if (vmat == 10u) spec = 0.7;
  else spec = 0.12;
  vec4 clip = vp * vec4(w, 1.0);
  gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);
  outColor = vec4(shade(base, n, w, emit, spec), 1.0);
}`;

const G_TERRAIN_VS = G_COMMON + `
layout(location=0) in vec3 p; layout(location=1) in vec3 nrm; out vec3 vw; out vec3 vn;
void main() { vw = p; vn = nrm; gl_Position = vp * vec4(p, 1.0); }`;
const G_TERRAIN_FS = G_COMMON + `
in vec3 vw; in vec3 vn; out vec4 outColor;
void main() {
  vec3 n = normalize(vn); vec3 w = vw; float h = w.y;
  float detail = vnoise(w.xz * 0.45) * 0.6 + vnoise(w.xz * 2.1) * 0.4;
  float big = vnoise(w.xz * 0.004);
  vec3 c = mix(vec3(0.27, 0.43, 0.17), vec3(0.42, 0.47, 0.2), big);
  c = mix(c, vec3(0.5, 0.46, 0.26), smoothstep(0.62, 0.85, vnoise(w.xz * 0.012)) * 0.6);
  c *= 0.82 + 0.3 * detail;
  c = mix(c, vec3(0.44, 0.41, 0.37) * (0.8 + 0.35 * detail), smoothstep(0.84, 0.74, n.y));
  c = mix(c, vec3(0.78, 0.71, 0.53) * (0.9 + 0.15 * detail), smoothstep(3.2 + detail * 1.6, 1.6, h));
  c = mix(c, vec3(0.52, 0.47, 0.35), smoothstep(0.0, -2.0, h));
  c = mix(c, vec3(0.95, 0.96, 0.98), smoothstep(205.0, 225.0, h + detail * 12.0) * smoothstep(0.7, 0.85, n.y));
  outColor = vec4(shade(c, n, w, vec3(0), 0.0), 1.0);
}`;

const G_SKIN_VS = G_COMMON + `
layout(location=0) in vec3 p; layout(location=1) in vec3 nrm; layout(location=2) in vec3 col; out vec3 vw; out vec3 vn; out vec3 vc;
void main() { vw = p; vn = nrm; vc = col; gl_Position = vp * vec4(p, 1.0); }`;
const G_SKIN_FS = G_COMMON + `
in vec3 vw; in vec3 vn; in vec3 vc; out vec4 outColor;
void main() {
  vec3 n = normalize(vn); vec3 v = normalize(eye.xyz - vw);
  float rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.0) * 0.06;
  outColor = vec4(shade(vc + vec3(rim), n, vw, vec3(0.0), 0.1), 1.0);
}`;
const G_WATER_VS = G_COMMON + `
layout(location=0) in vec3 g; out vec3 vw; out vec2 vbase; out float vdepth; out float vwh;
float seabed(vec2 p) { return textureLod(bathyTex, (p + ${f(BHALF)}) / ${f(BHALF * 2)}, 0.0).r * 40.0; }
void main() {
  vec2 c = floor(eye.xz / 4.0) * 4.0;
  vec2 base = c + g.xy * g.z;
  vec3 dv = vec3(0.0, 1.0, 0.0);
  if (wx.z > 0.5) {
    vec3 upL = normalize(eye.xyz - PC);
    vec3 exv = cross(vec3(0.0, 0.0, -1.0), upL); float exl = length(exv); if (exl < 0.0001) { exv = vec3(1.0, 0.0, 0.0); } else { exv = exv / exl; }
    vec3 nor = cross(upL, exv);
    dv = normalize(upL * PR + exv * (g.x * g.z) - nor * (g.y * g.z));
    base = (PC + dv * PR).xz;
  }
  float depth = seabed(base);
  float att = clamp(depth / 7.0, 0.12, 1.0);
  float fade = clamp(1.6 - g.z / 2500.0, 0.0, 1.0);
  vec3 p = vec3(base.x, 0.0, base.y);
  for (int k = 0; k < 4; k++) {
    vec4 W = WAVES[k]; float ph = dot(W.xy, base) * W.z - OMEGA[k] * eye.w; float a = W.w * att * fade * wx.x;
    p.y += a * sin(ph); p.x -= W.x * a * 1.1 * cos(ph); p.z -= W.y * a * 1.1 * cos(ph);
  }
  float dyw = p.y; vec2 dxz = vec2(p.x - base.x, p.z - base.y);
  if (wx.z > 0.5) { p = PC + dv * (PR + dyw); p.x += dxz.x; p.z += dxz.y; }
  else if (length(base) > 3500.0) {
    float dd = length(base); float a = atan(dd / PR); float A0 = 4000.0 / PR; float A1 = 12000.0 / PR;
    float lf = 0.0; if (a < A1) { lf = (1.0 / cos(a) - 1.0) * PR * (1.0 - smoothstep(A0, A1, a)); }
    p = PC + normalize(vec3(base.x, PR, base.y)) * (PR + lf + dyw); p.x += dxz.x; p.z += dxz.y;
  }
  vw = p; vbase = base; vdepth = depth; vwh = dyw; gl_Position = vp * vec4(p, 1.0);
}`;
const G_WATER_FS = G_COMMON + `
in vec3 vw; in vec2 vbase; in float vdepth; in float vwh; out vec4 outColor;
void main() {
  vec3 w = vw; float d = distance(eye.xyz, w); float t = eye.w;
  float att = clamp(vdepth / 7.0, 0.12, 1.0);
  vec2 g = vec2(0);
  for (int k = 0; k < 4; k++) { vec4 W = WAVES[k]; float ph = dot(W.xy, vbase) * W.z - OMEGA[k] * t; g += W.xy * (W.w * att * wx.x * W.z * cos(ph)) * clamp(2.0 - d * W.z / 150.0, 0.0, 1.0); }
  float rf = exp(-d * 0.006); vec2 b = vbase;
  g += vec2(cos(b.x * 0.9 + b.y * 0.4 - t * 2.6), cos(b.y * 1.1 - b.x * 0.3 - t * 2.2)) * 0.06 * rf;
  g += vec2(cos(b.x * 2.3 - b.y * 1.7 + t * 3.7), cos(b.y * 2.9 + b.x * 1.3 - t * 3.1)) * 0.035 * rf;
  vec3 upf = normalize(w - PC);
  vec3 exf = cross(vec3(0.0, 0.0, -1.0), upf); float exl = length(exf); if (exl < 0.0001) { exf = vec3(1.0, 0.0, 0.0); } else { exf = exf / exl; }
  vec3 nrf = cross(upf, exf);
  vec3 n = normalize(upf - exf * g.x + nrf * g.y);
  vec3 v = normalize(eye.xyz - w);
  float cosv = max(dot(n, v), 0.0);
  float fr = 0.02 + 0.98 * pow(1.0 - cosv, 5.0);
  vec3 r = reflect(-v, n); float rd = dot(r, upf); if (rd < 0.0) { r = r - 2.0 * rd * upf; }
  vec3 refl = skyColor(r);
  float shallow = exp(-vdepth / 5.0);
  vec3 body = mix(vec3(0.02, 0.1, 0.17), vec3(0.06, 0.36, 0.4), shallow);
  body = mix(body, vec3(0.42, 0.55, 0.45), exp(-vdepth / 1.2) * 0.7);
  body *= (0.55 + 0.45 * max(dot(n, sunDir()), 0.0)) * (1.0 - prm.y * 0.85) * (1.0 - prm.z * 0.3);
  vec3 col = mix(body, refl, fr);
  vec3 h = normalize(v + sunDir());
  col += ext.rgb * pow(max(dot(n, h), 0.0), 380.0) * 4.0 * (1.0 - prm.z * 0.8);
  float foam = smoothstep(0.6, 0.1, vdepth) * (0.4 + 0.4 * sin(t * 1.7 + (b.x + b.y) * 0.25)) * (0.5 + vnoise(b * 0.3 + t * 0.2));
  float crest = smoothstep(0.42, 0.62, vwh) * 0.35;
  col = mix(col, vec3(0.92, 0.95, 0.95), clamp(foam * 0.7 + crest * vnoise(b * 0.8 + t * 0.3), 0.0, 0.85));
  outColor = vec4(fogged(col, w), 1.0);
}`;

const G_SKY_VS = G_HEAD + `
out vec2 ndc;
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0; ndc = p; gl_Position = vec4(p, 1.0, 1.0); }`;
const G_SKY_FS = G_COMMON + `
in vec2 ndc; out vec4 outColor;
void main() { outColor = vec4(skyColor(normalize(camF.xyz + camR.xyz * ndc.x + camU.xyz * ndc.y)), 1.0); }`;

const G_SHADOW_VS = G_HEAD + `
layout(location=0) in vec4 p; layout(location=1) in vec4 s; out vec2 uv; flat out float al;
const vec2 QUAD[6] = vec2[6](vec2(-1, -1), vec2(1, -1), vec2(1, 1), vec2(-1, -1), vec2(1, 1), vec2(-1, 1));
void main() {
  vec2 k = QUAD[gl_VertexID]; float c = cos(p.w); float sn = sin(p.w);
  vec2 l = vec2(k.x * s.x, k.y * s.y);
  gl_Position = vp * vec4(p.x + l.x * c + l.y * sn, p.y + 0.07, p.z - l.x * sn + l.y * c, 1.0);
  uv = k; al = s.z;
}`;
const G_SHADOW_FS = G_HEAD + `
in vec2 uv; flat in float al; out vec4 outColor;
void main() { float d = dot(uv, uv); if (d > 1.0) discard; outColor = vec4(0.0, 0.0, 0.0, (1.0 - d) * (1.0 - d) * al); }`;

// ════════════════════════════════ shared helpers ════════════════════════════════
function polarGrid() {        // water: rings grow geometrically from 0.5 m to ~9 km
  const SEG = 96, rings = [0];
  let r = .5; while (r < 9000) { rings.push(r); r *= 1.075; }
  const v = [];
  for (const rr of rings) for (let s = 0; s < SEG; s++) { const a = s / SEG * Math.PI * 2; v.push(Math.cos(a), Math.sin(a), rr); }
  const idx = [];
  for (let k = 0; k + 1 < rings.length; k++) for (let s = 0; s < SEG; s++) {
    const a = k * SEG + s, b = k * SEG + (s + 1) % SEG, c = a + SEG, d = b + SEG;
    idx.push(a, c, b, b, c, d);
  }
  return { v: new Float32Array(v), i: new Uint32Array(idx) };
}

// ════════════════════════════════ WebGPU backend ════════════════════════════════
async function initWebGPU(canvas) {
  if (!navigator.gpu) return null;
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) return null;
  const device = await adapter.requestDevice();
  const ctx = canvas.getContext('webgpu');
  canvas.dataset.used = 1;
  const format = navigator.gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format, alphaMode: 'opaque' });
  const SAMPLES = 4;
  const info = adapter.info || {};
  let lost = null; device.lost.then(i => { lost = i; });

  const ubo = device.createBuffer({ size: UBO_FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const bathyTex = device.createTexture({ size: [BATHY, BATHY], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  const samp = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  const VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
  const bgl = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: VF, buffer: {} },
    { binding: 1, visibility: VF, texture: {} },
    { binding: 2, visibility: VF, sampler: {} }] });
  const bind = device.createBindGroup({ layout: bgl, entries: [{ binding: 0, resource: { buffer: ubo } }, { binding: 1, resource: bathyTex.createView() }, { binding: 2, resource: samp }] });
  const layout = device.createPipelineLayout({ bindGroupLayouts: [bgl] });
  const v4 = (n, stride, step = 'instance') => ({ arrayStride: stride, stepMode: step, attributes: Array.from({ length: n }, (_, i) => ({ shaderLocation: i, offset: i * 16, format: 'float32x4' })) });
  const make = (code, buffers, { depthWrite = true, compare = 'greater', blend = null, cull = 'back' } = {}) => {
    const module = device.createShaderModule({ code });
    return device.createRenderPipelineAsync({
      layout, vertex: { module, entryPoint: 'vs', buffers },
      fragment: { module, entryPoint: 'fs', targets: [{ format, blend: blend || undefined }] },
      primitive: { topology: 'triangle-list', cullMode: cull },
      depthStencil: { format: 'depth32float', depthWriteEnabled: depthWrite, depthCompare: compare },
      multisample: { count: SAMPLES },
    });
  };
  const alpha = { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } };
  const [boxP, terrainP, waterP, skyP, shadowP, roundP, skinP] = await Promise.all([
    make(W_BOX, [v4(4, 64)]),
    make(W_TERRAIN, [{ arrayStride: 24, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }] }]),
    make(W_WATER, [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }], { cull: 'none' }),
    make(W_SKY, [], { depthWrite: false, compare: 'greater-equal', cull: 'none' }),
    make(W_SHADOW, [v4(2, 32)], { depthWrite: false, blend: alpha, cull: 'none' }),
    make(W_ROUND, [v4(4, 64)]),
    make(W_SKIN, [{ arrayStride: 36, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }, { shaderLocation: 2, offset: 24, format: 'float32x3' }] }], { cull: 'none' }),
  ]);
  const vbuf = (data, usage) => { const b = device.createBuffer({ size: Math.max(16, data.byteLength + 3 & ~3), usage: usage | GPUBufferUsage.COPY_DST }); device.queue.writeBuffer(b, 0, data); return b; };
  const grid = polarGrid();
  const water = { v: vbuf(grid.v, GPUBufferUsage.VERTEX), i: vbuf(grid.i, GPUBufferUsage.INDEX), n: grid.i.length };
  let terrain = null, color = null, depth = null;

  return {
    backend: 'WebGPU', reversedZ: true, adapter, device,
    gpu: [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') || 'unknown',
    get lost() { return lost; },
    setTerrain(verts, index) { terrain = { v: vbuf(verts, GPUBufferUsage.VERTEX), i: vbuf(index, GPUBufferUsage.INDEX), n: index.length }; },
    setBathy(data) { device.queue.writeTexture({ texture: bathyTex }, data, { bytesPerRow: BATHY * 4 }, [BATHY, BATHY]); },
    instances(cap, floats = 16) {
      const b = device.createBuffer({ size: cap * floats * 4, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      return { b, cap, floats, count: 0, write(data, count, from = 0) { count = Math.min(count, cap); if (count - from > 0) device.queue.writeBuffer(b, from * floats * 4, data, from * floats, (count - from) * floats); this.count = count; } };
    },
    // a skinned mesh pool: vcap vertices of position, normal, colour, and a fixed index buffer
    mesh(vcap, indices) {
      const b = device.createBuffer({ size: vcap * 36, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }), ib = vbuf(indices, GPUBufferUsage.INDEX);
      return { b, ib, count: 0, write(data, nVerts, nIdx) { if (nVerts > 0) device.queue.writeBuffer(b, 0, data, 0, nVerts * 9); this.count = nIdx; }, setIndices(arr, n) { if (n > 0) device.queue.writeBuffer(ib, 0, arr, 0, n); } };
    },
    resize(w, h) {
      color?.destroy(); depth?.destroy();
      color = device.createTexture({ size: [w, h], format, sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT });
      depth = device.createTexture({ size: [w, h], format: 'depth32float', sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    },
    // frame: { u: Float32Array, outdoor: bool, boxes: [inst...], shadows: inst|null, clear: [r,g,b] }
    render(fr) {
      device.queue.writeBuffer(ubo, 0, fr.u);
      const enc = device.createCommandEncoder();
      const c = fr.clear;
      const pass = enc.beginRenderPass({
        colorAttachments: [{ view: color.createView(), resolveTarget: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'discard', clearValue: { r: c[0], g: c[1], b: c[2], a: 1 } }],
        depthStencilAttachment: { view: depth.createView(), depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'discard' },
      });
      let calls = 0, tris = 0;
      pass.setBindGroup(0, bind);
      pass.setPipeline(boxP);
      for (const s of fr.boxes) if (s.count) { pass.setVertexBuffer(0, s.b); pass.draw(18, s.count); calls++; tris += s.count * 6; }
      if (fr.rounds) { pass.setPipeline(roundP); for (const s of fr.rounds) if (s.count) { pass.setVertexBuffer(0, s.b); pass.draw(18, s.count); calls++; tris += s.count * 6; } }
      if (fr.skin && fr.skin.count) { pass.setPipeline(skinP); pass.setVertexBuffer(0, fr.skin.b); pass.setIndexBuffer(fr.skin.ib, 'uint32'); pass.drawIndexed(fr.skin.count); calls++; tris += fr.skin.count / 3; }
      if (fr.planet && fr.planet.count) { pass.setPipeline(skinP); pass.setVertexBuffer(0, fr.planet.b); pass.setIndexBuffer(fr.planet.ib, 'uint32'); pass.drawIndexed(fr.planet.count); calls++; tris += fr.planet.count / 3; }
      if (fr.outdoor && terrain) { pass.setPipeline(terrainP); pass.setVertexBuffer(0, terrain.v); pass.setIndexBuffer(terrain.i, 'uint32'); pass.drawIndexed(terrain.n); calls++; tris += terrain.n / 3; }
      if (fr.shadows && fr.shadows.count) { pass.setPipeline(shadowP); pass.setVertexBuffer(0, fr.shadows.b); pass.draw(6, fr.shadows.count); calls++; tris += fr.shadows.count * 2; }
      if (fr.outdoor) {
        pass.setPipeline(waterP); pass.setVertexBuffer(0, water.v); pass.setIndexBuffer(water.i, 'uint32'); pass.drawIndexed(water.n); calls++; tris += water.n / 3;
        pass.setPipeline(skyP); pass.draw(3); calls++; tris++;
      }
      pass.end();
      device.queue.submit([enc.finish()]);
      return { calls, tris };
    },
  };
}

// ════════════════════════════════ WebGL2 backend ════════════════════════════════
function initWebGL2(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance', depth: true, stencil: false, preserveDrawingBuffer: false });
  if (!gl) return null;
  const compile = (vs, fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => i + 1 + ': ' + l).join('\n'));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const bi = gl.getUniformBlockIndex(p, 'U'); if (bi !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, bi, 0);
    gl.useProgram(p); const t = gl.getUniformLocation(p, 'bathyTex'); if (t) gl.uniform1i(t, 0);
    return p;
  };
  const boxP = compile(G_BOX_VS, G_BOX_FS), terrainP = compile(G_TERRAIN_VS, G_TERRAIN_FS), waterP = compile(G_WATER_VS, G_WATER_FS);
  const skyP = compile(G_SKY_VS, G_SKY_FS), shadowP = compile(G_SHADOW_VS, G_SHADOW_FS), roundP = compile(G_ROUND_VS, G_ROUND_FS), skinP = compile(G_SKIN_VS, G_SKIN_FS);
  const ubo = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, ubo); gl.bufferData(gl.UNIFORM_BUFFER, UBO_FLOATS * 4, gl.DYNAMIC_DRAW); gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, ubo);
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, BATHY, BATHY, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(BATHY * BATHY * 4));
  const meshVao = (verts, index, attrs) => {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    for (const [loc, size, stride, off] of attrs) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off); }
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, n: index.length };
  };
  const grid = polarGrid();
  const water = meshVao(grid.v, grid.i, [[0, 3, 12, 0]]);
  const empty = gl.createVertexArray();
  let terrain = null;
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);
  return {
    backend: 'WebGL2', reversedZ: false,
    gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    get lost() { return gl.isContextLost() ? { message: 'WebGL context lost' } : null; },
    setTerrain(verts, index) { terrain = meshVao(verts, index, [[0, 3, 24, 0], [1, 3, 24, 12]]); },
    setBathy(data) { gl.bindTexture(gl.TEXTURE_2D, tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, BATHY, BATHY, gl.RGBA, gl.UNSIGNED_BYTE, data); },
    instances(cap, floats = 16) {
      const vao = gl.createVertexArray(), b = gl.createBuffer();
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, cap * floats * 4, gl.DYNAMIC_DRAW);
      for (let i = 0; i < floats / 4; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, floats * 4, i * 16); gl.vertexAttribDivisor(i, 1); }
      gl.bindVertexArray(null);
      return { vao, cap, floats, count: 0, write(data, count, from = 0) { count = Math.min(count, cap); if (count - from > 0) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferSubData(gl.ARRAY_BUFFER, from * floats * 4, data, from * floats, (count - from) * floats); } this.count = count; } };
    },
    mesh(vcap, indices) {
      const vao = gl.createVertexArray(), b = gl.createBuffer(), ib = gl.createBuffer();
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, vcap * 36, gl.DYNAMIC_DRAW);
      for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 36, i * 12); }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW); gl.bindVertexArray(null);
      return { vao, b, count: 0, write(data, nVerts, nIdx) { if (nVerts > 0) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, nVerts * 9); } this.count = nIdx; }, setIndices(arr, n) { if (n > 0) { gl.bindVertexArray(vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, arr, 0, n); gl.bindVertexArray(null); } } };
    },
    resize(w, h) { gl.viewport(0, 0, w, h); },
    render(fr) {
      gl.bindBuffer(gl.UNIFORM_BUFFER, ubo); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, fr.u);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
      const c = fr.clear; gl.clearColor(c[0], c[1], c[2], 1); gl.clearDepth(1);
      gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.depthFunc(gl.LESS); gl.enable(gl.CULL_FACE); gl.disable(gl.BLEND);
      let calls = 0, tris = 0;
      gl.useProgram(boxP);
      for (const s of fr.boxes) if (s.count) { gl.bindVertexArray(s.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 18, s.count); calls++; tris += s.count * 6; }
      if (fr.rounds) { gl.useProgram(roundP); for (const s of fr.rounds) if (s.count) { gl.bindVertexArray(s.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 18, s.count); calls++; tris += s.count * 6; } }
      if (fr.skin && fr.skin.count) { gl.disable(gl.CULL_FACE); gl.useProgram(skinP); gl.bindVertexArray(fr.skin.vao); gl.drawElements(gl.TRIANGLES, fr.skin.count, gl.UNSIGNED_INT, 0); gl.enable(gl.CULL_FACE); calls++; tris += fr.skin.count / 3; }
      if (fr.planet && fr.planet.count) { gl.disable(gl.CULL_FACE); gl.useProgram(skinP); gl.bindVertexArray(fr.planet.vao); gl.drawElements(gl.TRIANGLES, fr.planet.count, gl.UNSIGNED_INT, 0); gl.enable(gl.CULL_FACE); calls++; tris += fr.planet.count / 3; }
      if (fr.outdoor && terrain) { gl.useProgram(terrainP); gl.bindVertexArray(terrain.vao); gl.drawElements(gl.TRIANGLES, terrain.n, gl.UNSIGNED_INT, 0); calls++; tris += terrain.n / 3; }
      if (fr.shadows && fr.shadows.count) {
        gl.useProgram(shadowP); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
        gl.bindVertexArray(fr.shadows.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, fr.shadows.count); calls++; tris += fr.shadows.count * 2;
        gl.disable(gl.BLEND); gl.depthMask(true);
      }
      if (fr.outdoor) {
        gl.disable(gl.CULL_FACE);
        gl.useProgram(waterP); gl.bindVertexArray(water.vao); gl.drawElements(gl.TRIANGLES, water.n, gl.UNSIGNED_INT, 0); calls++; tris += water.n / 3;
        gl.useProgram(skyP); gl.depthMask(false); gl.depthFunc(gl.LEQUAL); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3); calls++; tris++;
        gl.depthMask(true);
      }
      gl.bindVertexArray(null);
      return { calls, tris };
    },
  };
}

export async function createGfx(canvas, { forceGL = false } = {}) {
  let g = null, why = '';
  if (!forceGL) { try { g = await initWebGPU(canvas); } catch (e) { why = e.message; console.warn('WebGPU failed, using WebGL2', e); } }
  if (!g) {
    // a canvas that has handed out a WebGPU context cannot give WebGL2: swap in a fresh one
    if (canvas.dataset.used) { const c = canvas.cloneNode(); canvas.replaceWith(c); canvas = c; }
    g = initWebGL2(canvas);
    if (g && why) g.fallbackReason = why;
  }
  if (!g) throw new Error('This browser has neither WebGPU nor WebGL2.');
  g.canvas = canvas;
  return g;
}
