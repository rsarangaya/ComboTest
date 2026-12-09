// Cel shading: one hard light/shadow edge, shadows painted in a cool violet instead of darkened, a thin rim light and an optional
// two-tone painted pattern (grass patches, worn stone) in world space.
shader_type spatial;

uniform vec4 albedo : source_color = vec4(1.0);
uniform vec3 shadow_tint = vec3(0.50, 0.47, 0.74);
uniform float rim = 0.45;
uniform float spec = 0.0;
uniform float pattern = 0.0;
uniform float pattern_scale = 0.12;
uniform vec4 pattern_color : source_color = vec4(0.0, 0.0, 0.0, 1.0);
uniform float emission = 0.0;
uniform float ripple = 0.0;           // rings spreading from the origin (the fountain), from the original game

varying vec3 wpos;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
	vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec3 c = albedo.rgb;
	if (pattern > 0.0) {
		vec2 q = wpos.xz + wpos.y * 0.5;
		float n = vnoise(q * pattern_scale) * 0.65 + vnoise(q * pattern_scale * 3.7) * 0.35;
		c = mix(c, pattern_color.rgb, step(0.57, n) * pattern);
	}
	if (ripple > 0.0) c += ripple * sin(length(wpos.xz) * 6.0 - TIME * 4.0);
	ALBEDO = c;
	EMISSION = c * emission;
	ROUGHNESS = 1.0;
	SPECULAR = 0.0;
}

void light() {
	float ndl = dot(NORMAL, LIGHT);
	float lit = smoothstep(0.0, 0.04, ndl) * smoothstep(0.3, 0.5, ATTENUATION);
	vec3 lc = LIGHT_COLOR / PI;
	DIFFUSE_LIGHT += lc * mix(shadow_tint, vec3(1.0), lit);
	float fres = 1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0);
	DIFFUSE_LIGHT += lc * smoothstep(0.66, 0.7, fres) * rim * (0.35 + 0.65 * lit);
	vec3 h = normalize(LIGHT + VIEW);
	SPECULAR_LIGHT += lc * step(0.985, dot(NORMAL, h)) * spec * lit;
}
