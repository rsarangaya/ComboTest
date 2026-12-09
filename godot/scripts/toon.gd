extends RefCounted
# Shared cel-shaded materials, one per colour and option set, each with its ink outline as a second pass.

const TOON := preload("res://shaders/toon.gdshader")
const OUTLINE := preload("res://shaders/outline.gdshader")

static var cache := {}

# opts: any toon.gdshader uniform, plus "outline" (bool, default true) and "width" (outline pixels, default 2)
static func mat(col: Color, box: bool = false, opts: Dictionary = {}) -> ShaderMaterial:
	var key := col.to_html() + str(box) + str(opts)
	if cache.has(key):
		return cache[key]
	var m := ShaderMaterial.new()
	m.shader = TOON
	m.set_shader_parameter("albedo", col)
	for k in opts:
		if k != "outline" and k != "width":
			m.set_shader_parameter(k, opts[k])
	if opts.get("outline", true):
		var o := ShaderMaterial.new()
		o.shader = OUTLINE
		o.set_shader_parameter("box_mode", box)
		o.set_shader_parameter("width_px", opts.get("width", 2.0))
		m.next_pass = o
	cache[key] = m
	return m
