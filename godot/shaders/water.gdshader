// The ocean, ported from the original ComboTest water: four Gerstner waves moving the surface (gentler in the shallows), two layers of
// fast ripples in the normals, a Fresnel reflection of the sky, the sun's glint, shore foam and whitecaps on the crests. The near
// sheet follows the camera; the far sheet (far = true) fills the rest of the sea and skips the square the near sheet covers.
shader_type spatial;
render_mode unshaded, cull_disabled;

uniform vec3 sun_dir = vec3(0.47, 0.64, 0.6);
uniform float shore_r = 236.7;
uniform float fade_near = 120.0;
uniform float fade_far = 200.0;
uniform bool far = false;
uniform vec2 near_centre = vec2(0.0);
uniform float near_half = 235.0;
uniform vec3 top_col : source_color = vec3(0.18, 0.34, 0.72);
uniform vec3 mid_col : source_color = vec3(0.47, 0.69, 0.95);
uniform vec3 hor_col : source_color = vec3(1.0, 0.84, 0.70);
uniform vec3 deep_col : source_color = vec3(0.03, 0.2, 0.46);
uniform vec3 shallow_col : source_color = vec3(0.08, 0.55, 0.64);
uniform vec3 sand_col : source_color = vec3(0.62, 0.8, 0.66);

const vec4 WAVES[4] = vec4[4](vec4(0.8, 0.6, 0.10134, 0.34), vec4(0.19996, 0.97981, 0.19040, 0.2), vec4(-0.6, 0.8, 0.34907, 0.11), vec4(0.95359, -0.30113, 0.66139, 0.05));
const float OMEGA[4] = float[4](0.99707, 1.36667, 1.85053, 2.54718);

varying vec3 wv;
varying vec2 vb;
varying float vdepth;
varying float vwh;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
	vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float depth_at(vec2 p) {
	float r = length(p);
	return clamp((r - shore_r) * 0.107, 0.0, 3.0) + clamp((r - 262.0) * 0.3, 0.0, 37.0);
}
vec3 sky_col(vec3 d) {
	vec3 c = mix(hor_col, mid_col, smoothstep(-0.02, 0.22, d.y));
	return mix(c, top_col, smoothstep(0.22, 0.85, d.y));
}

void vertex() {
	vec3 wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	vec2 base = wp.xz;
	float depth = depth_at(base);
	float att = clamp(depth / 7.0, 0.12, 1.0);
	float fade = far ? 0.0 : 1.0 - smoothstep(fade_near, fade_far, distance(base, CAMERA_POSITION_WORLD.xz));
	vec3 off = vec3(0.0);
	for (int k = 0; k < 4; k++) {
		vec4 W = WAVES[k];
		float ph = dot(W.xy, base) * W.z - OMEGA[k] * TIME;
		float a = W.w * att * fade;
		off.y += a * sin(ph);
		off.x -= W.x * a * 1.1 * cos(ph);
		off.z -= W.y * a * 1.1 * cos(ph);
	}
	VERTEX += off;
	wv = wp + off;
	vb = base;
	vdepth = depth;
	vwh = off.y;
}

void fragment() {
	if (far && abs(vb.x - near_centre.x) < near_half && abs(vb.y - near_centre.y) < near_half) discard;
	vec3 eye = CAMERA_POSITION_WORLD;
	float d = distance(eye, wv);
	float t = TIME;
	float att = clamp(vdepth / 7.0, 0.12, 1.0);
	vec2 g = vec2(0.0);
	for (int k = 0; k < 4; k++) {
		vec4 W = WAVES[k];
		float ph = dot(W.xy, vb) * W.z - OMEGA[k] * t;
		g += W.xy * (W.w * att * W.z * cos(ph)) * clamp(2.0 - d * W.z / 150.0, 0.0, 1.0);
	}
	float rf = exp(-d * 0.006);
	vec2 b = vb;
	g += vec2(cos(b.x * 0.9 + b.y * 0.4 - t * 2.6), cos(b.y * 1.1 - b.x * 0.3 - t * 2.2)) * 0.06 * rf;
	g += vec2(cos(b.x * 2.3 - b.y * 1.7 + t * 3.7), cos(b.y * 2.9 + b.x * 1.3 - t * 3.1)) * 0.035 * rf;
	vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
	vec3 v = normalize(eye - wv);
	float cosv = max(dot(n, v), 0.0);
	float fr = 0.02 + 0.8 * pow(1.0 - cosv, 5.0);
	vec3 r = reflect(-v, n);
	r.y = abs(r.y) + 0.12;          // lean the reflection toward the blue sky above the peach horizon
	vec3 refl = sky_col(r);
	float shallow = exp(-vdepth / 5.0);
	vec3 body = mix(deep_col, shallow_col, shallow);
	body = mix(body, sand_col, exp(-vdepth / 1.2) * 0.7);
	vec3 sd = normalize(sun_dir);
	body *= 0.62 + 0.38 * max(dot(n, sd), 0.0);
	vec3 col = mix(body, refl, fr);
	vec3 h = normalize(v + sd);
	col += vec3(1.0, 0.95, 0.85) * pow(max(dot(n, h), 0.0), 380.0) * 4.0;
	float foam = smoothstep(0.6, 0.1, vdepth) * (0.4 + 0.4 * sin(t * 1.7 + (b.x + b.y) * 0.25)) * (0.5 + vnoise(b * 0.3 + t * 0.2));
	float crest = smoothstep(0.42, 0.62, vwh) * 0.35;
	col = mix(col, vec3(0.92, 0.95, 0.95), clamp(foam * 0.7 + crest * vnoise(b * 0.8 + t * 0.3), 0.0, 0.85));
	ALBEDO = col;
}
