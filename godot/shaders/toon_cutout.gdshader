// Cel shading with alpha cut-out (hair tips, lace): see toon.gdshaderinc.
shader_type spatial;
render_mode cull_disabled;
#define CUTOUT
#include "res://shaders/toon.gdshaderinc"
