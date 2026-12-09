// Screen pass: a little extra saturation, a warm vignette and anime speed lines that close in from the edges when you go fast.
shader_type canvas_item;

uniform sampler2D screen_tex : hint_screen_texture, filter_linear;
uniform float speed = 0.0;
uniform float sat = 1.12;

float hash1(float x) { return fract(sin(x * 91.17) * 43758.5453); }

void fragment() {
	vec2 uv = SCREEN_UV;
	vec3 c = texture(screen_tex, uv).rgb;
	float l = dot(c, vec3(0.299, 0.587, 0.114));
	c = mix(vec3(l), c, sat);
	vec2 d = uv - 0.5;
	d.x *= SCREEN_PIXEL_SIZE.y / SCREEN_PIXEL_SIZE.x;
	float r = length(d);
	c *= mix(vec3(1.0), vec3(0.78, 0.7, 0.86), smoothstep(0.35, 0.95, r));
	if (speed > 0.001) {
		float a = atan(d.y, d.x);
		float k = floor(a * 38.0);
		float tick = floor(TIME * 18.0);
		float on = step(0.72, hash1(k * 3.1 + tick * 17.7));
		float len = 0.62 - hash1(k + tick * 5.3) * 0.18 - speed * 0.12;
		float edge = smoothstep(len, len + 0.08, r);
		float thin = 1.0 - smoothstep(0.0, 0.32, abs(fract(a * 38.0) - 0.5) * 2.0);
		c = mix(c, vec3(1.0), on * edge * thin * speed * 0.75);
	}
	COLOR = vec4(c, 1.0);
}
