// Ink outline: the back faces pushed out by a constant number of pixels. Boxes push along the corner directions so their edges stay closed.
shader_type spatial;
render_mode unshaded, cull_front, shadows_disabled;

uniform vec4 color : source_color = vec4(0.13, 0.09, 0.17, 1.0);
uniform float width_px = 2.0;
uniform bool box_mode = false;
uniform bool attr_dir = false;          // merged scenery: the push direction is in UV.xy and UV2.x (UV2.y = 1), else the normal

void vertex() {
	float dist = max(-(MODELVIEW_MATRIX * vec4(VERTEX, 1.0)).z, 0.05);
	float w = width_px * dist * 2.0 / (VIEWPORT_SIZE.y * PROJECTION_MATRIX[1][1]);
	vec3 dir = box_mode ? sign(VERTEX) : NORMAL;
	if (attr_dir) dir = UV2.y > 0.5 ? vec3(UV.x, UV.y, UV2.x) : NORMAL;
	VERTEX += dir * w;
}

void fragment() {
	ALBEDO = color.rgb;
}
