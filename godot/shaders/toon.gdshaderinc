// Cel shading: one hard light/shadow edge, shadows painted in a cool violet instead of darkened, a thin rim light and an optional
// two-tone painted pattern (grass patches, worn stone) in world space.

uniform vec4 albedo : source_color = vec4(1.0);
uniform bool use_tex = false;            // VRoid characters: their own colour texture
uniform sampler2D albedo_tex : source_color, filter_linear_mipmap, repeat_enable;
uniform vec3 shadow_tint = vec3(0.50, 0.47, 0.74);
uniform float rim = 0.45;
uniform float spec = 0.0;
uniform float spec_size = 0.985;          // lower: broader glossy highlights (hair)
uniform float pattern = 0.0;
uniform float pattern_scale = 0.12;
uniform vec4 pattern_color : source_color = vec4(0.0, 0.0, 0.0, 1.0);
uniform float emission = 0.0;
uniform float ripple = 0.0;            // rings spreading from the origin (the fountain), from the original game
uniform bool use_vcol = false;
uniform float soft_shade = 0.0;          // skin: a soft fall-off into the shadow colour toward the edges, for roundness          // merged scenery carries its colour in the vertices

// characters: an anime face painted on the head, and up to two flat panels in object space (a shirt under an open jacket, a back patch)
uniform bool face = false;
uniform float face_scale = 1.35;
uniform float face_drop = 0.14;           // moves the features down the head (radians of latitude)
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
	vec4 tx = use_tex ? texture(albedo_tex, UV) : vec4(1.0);
	c *= tx.rgb;
#ifdef CUTOUT
	ALPHA = tx.a;
	ALPHA_SCISSOR_THRESHOLD = 0.5;
#endif
#ifdef BLEND
	ALPHA = tx.a * albedo.a;
#endif
	if (pattern > 0.0) {
		vec2 q = wpos.xz + wpos.y * 0.5;
		float n = vnoise(q * pattern_scale) * 0.65 + vnoise(q * pattern_scale * 3.7) * 0.35;
		c = mix(c, pattern_color.rgb, step(0.57, n) * pattern);
	}
	if (panel1_side != 0.0 && opos.x > panel1_rect.x && opos.x < panel1_rect.y && opos.y > panel1_rect.z && opos.y < panel1_rect.w && opos.z * panel1_side > 0.0) c = panel1_color.rgb;
	if (panel2_side != 0.0 && opos.x > panel2_rect.x && opos.x < panel2_rect.y && opos.y > panel2_rect.z && opos.y < panel2_rect.w && opos.z * panel2_side > 0.0) c = panel2_color.rgb;
	if (face) {
		vec3 d = normalize(opos);
		if (d.z < 0.45) {
			float u = atan(d.x, -d.z);
			float v = asin(clamp(d.y, -1.0, 1.0));
			u /= face_scale;                                   // the features spread over more of the head
			v = (v + 0.1 + face_drop) / face_scale - 0.1;
			for (int i = 0; i < 2; i++) {
				float sd = i == 0 ? -1.0 : 1.0;
				float x = (u - sd * 0.36) / 0.19;              // across the eye, -1..1
				float y = (v + 0.03 - x * sd * 0.015) / 0.092;   // up the eye, outer corner a touch higher
				float lid = 1.0 - x * x;                        // almond: pointed at both corners
				if (abs(x) < 1.0 && y < lid * 0.85 && y > -lid * 0.75) {
					c = vec3(0.95, 0.94, 0.93);
					vec2 ir = vec2((u - sd * 0.35) / 0.085, (v + 0.045) / 0.1);
					if (length(ir) < 1.0) {
						c = mix(iris_color.rgb * 1.1, iris_color.rgb * 0.35, smoothstep(-0.6, 0.5, ir.y));
						if (length(ir) < 0.45) c = iris_color.rgb * 0.15;
						if (length(vec2((u - sd * 0.35 + 0.025) / 0.018, (v - 0.0) / 0.02)) < 1.0) c = vec3(0.95);
					}
				}
				if (abs(x) < 1.08 && y > lid * 0.55 && y < lid * 0.85 + 0.55) c = vec3(0.09, 0.06, 0.07);    // heavy upper lid
				if (abs(x) < 0.8 && abs(y + lid * 0.75 + 0.12) < 0.1) c = mix(c, vec3(0.45, 0.3, 0.3), 0.6);   // thin lower lid
				float bx = (u - sd * 0.37) / 0.15;              // brows: straight, low, angled down toward the nose
				float bv = 0.1 + bx * sd * 0.045;
				if (abs(bx) < 1.0 && abs(v - bv) < 0.02 - (bx * sd + 1.0) * 0.004) c = brow_color.rgb;
			}
			if (abs(u) < 0.075 && abs(v + 0.37 + u * u * 1.2) < 0.008) c = vec3(0.45, 0.24, 0.22);                    // a flat, set mouth
		}
	}
	if (ripple > 0.0) c += ripple * sin(length(wpos.xz) * 6.0 - TIME * 4.0);
	if (soft_shade > 0.0) c = mix(c, c * shadow_tint * 1.1, soft_shade * smoothstep(0.3, 0.95, 1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0)));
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
	SPECULAR_LIGHT += lc * step(spec_size, dot(NORMAL, h)) * spec * lit;
}
