// Anime sky: deep blue to a warm peach horizon, a soft sun, flat painted clouds with white tops and lavender undersides.
shader_type sky;

uniform vec3 top_col : source_color = vec3(0.18, 0.34, 0.72);
uniform vec3 mid_col : source_color = vec3(0.47, 0.69, 0.95);
uniform vec3 hor_col : source_color = vec3(1.0, 0.84, 0.70);
uniform vec3 ground_col : source_color = vec3(0.62, 0.66, 0.85);
uniform vec3 cloud_lit : source_color = vec3(1.0, 0.98, 0.95);
uniform vec3 cloud_shade : source_color = vec3(0.84, 0.82, 0.97);

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
	vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
	float s = 0.0, a = 0.5;
	for (int i = 0; i < 5; i++) { s += vnoise(p) * a; p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
	return s;
}

void sky() {
	vec3 d = EYEDIR;
	float y = d.y;
	vec3 c = mix(hor_col, mid_col, smoothstep(-0.02, 0.22, y));
	c = mix(c, top_col, smoothstep(0.22, 0.85, y));
	if (y < 0.0) c = mix(hor_col, ground_col, smoothstep(0.0, -0.25, y));
	float sd = dot(d, LIGHT0_DIRECTION);
	c = mix(c, vec3(1.0, 0.97, 0.88), smoothstep(0.9975, 0.9985, sd));
	c += vec3(1.0, 0.78, 0.5) * pow(max(sd, 0.0), 40.0) * 0.3;
	if (y > 0.0) {
		vec2 p = d.xz / (y + 0.12) * 0.9;
		float n = fbm(p * 0.8);
		float body = smoothstep(0.54, 0.56, n);
		float top = smoothstep(0.6, 0.62, fbm(p * 0.8 + vec2(0.03, -0.05)) + (n - 0.55) * 0.6);
		vec3 cc = mix(cloud_shade, cloud_lit, top);
		c = mix(c, cc, body * smoothstep(0.0, 0.1, y));
	}
	COLOR = c;
}
