// Cel shading, see-through (eyelashes, brows, eye highlights): see toon.gdshaderinc.
shader_type spatial;
render_mode cull_disabled, depth_draw_never;
#define BLEND
#include "res://shaders/toon.gdshaderinc"
