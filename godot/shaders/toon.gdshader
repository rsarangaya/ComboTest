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
uniform float ripple = 0.0;            // rings spreading from the origin (the fountain), from the original game
uniform bool use_vcol = false;          // merged scenery carries its colour in the vertices

// characters: an anime face painted on the head, and up to two flat panels in object space (a shirt under an open jacket, a back patch)
uniform bool face = false;
uniform vec4 iris_color : source_color = vec4(0.45, 0.25, 0.12, 1.0);
uniform vec4 brow_color : source_color = vec4(0.23, 0.16, 0.14, 1.0);
uniform vec4 panel1_rect = vec4(0.0);      // x min, x max, y min, y max
uniform float panel1_side = 0.0;           // -1: on the front (-z), +1: on the back
uniform vec4 panel1_color : source_color = vec4(1.0);
uniform vec4 panel2_rect = vec4(0.0);
uniform float panel2_side = 0.0;
uniform vec4 panel2_color : source_color = vec4(1.0);

varying vec3 wpos;
varying vec3 opos;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
	vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	opos = VERTEX;
}

void fragment() {
	vec3 c = use_vcol ? COLOR.rgb : albedo.rgb;
	if (pattern > 0.0) {
		vec2 q = wpos.xz + wpos.y * 0.5;
		float n = vnoise(q * pattern_scale) * 0.65 + vnoise(q * pattern_scale * 3.7) * 0.35;
		c = mix(c, pattern_color.rgb, step(0.57, n) * pattern);
	}
	if (panel1_side != 0.0 && opos.x > panel1_rect.x && opos.x < panel1_rect.y && opos.y > panel1_rect.z && opos.y < panel1_rect.w && opos.z * panel1_side > 0.0) c = panel1_color.rgb;
	if (panel2_side != 0.0 && opos.x > panel2_rect.x && opos.x < panel2_rect.y && opos.y > panel2_rect.z && opos.y < panel2_rect.w && opos.z * panel2_side > 0.0) c = panel2_color.rgb;
	if (face) {
		vec3 d = normalize(opos);
		if (d.z < 0.3) {
			float u = atan(d.x, -d.z);
			float v = asin(clamp(d.y, -1.0, 1.0));
			for (int i = 0; i < 2; i++) {
				float sd = i == 0 ? -1.0 : 1.0;
				vec2 e = vec2((u - sd * 0.36) / 0.15, (v + 0.03) / 0.16);
				if (length(e) < 1.0) {
					c = vec3(0.97, 0.96, 0.95);
					vec2 ir = vec2((u - sd * 0.345) / 0.1, (v + 0.02) / 0.15);
					if (length(ir) < 1.0) {
						c = mix(iris_color.rgb * 1.35, iris_color.rgb * 0.4, smoothstep(-0.8, 0.6, ir.y));
						if (length(ir * vec2(1.1, 0.95)) < 0.42) c = iris_color.rgb * 0.18;
						if (length(vec2((u - sd * 0.345 + 0.035) / 0.032, (v - 0.035) / 0.038)) < 1.0) c = vec3(1.0);
						if (length(vec2((u - sd * 0.345 - 0.03) / 0.016, (v + 0.08) / 0.018)) < 1.0) c = vec3(1.0);
					}
					if (e.y > 0.62) c = vec3(0.1, 0.06, 0.07);
				}
				vec2 wing = vec2((u - sd * 0.5) / 0.045, (v - 0.05) / 0.022);
				if (length(wing) < 1.0 && abs(u) > 0.42) c = vec3(0.1, 0.06, 0.07);
				float bu = (u - sd * 0.37) / 0.14;
				if (abs(bu) < 1.0 && abs(v - (0.2 - bu * bu * 0.035)) < 0.014) c = brow_color.rgb;
				vec2 bl = vec2((u - sd * 0.43) / 0.1, (v + 0.17) / 0.045);
				c = mix(c, vec3(0.98, 0.58, 0.58), 0.4 * (1.0 - smoothstep(0.5, 1.0, length(bl))));
			}
			if (abs(u) < 0.065 && abs(v + 0.37 - u * u * 2.0) < 0.011) c = vec3(0.5, 0.22, 0.2);
		}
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
