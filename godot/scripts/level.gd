extends Node3D
# A movement playground in a painted fantasy town: a plaza and fountain, a ring of houses with slide-able roofs, a sky deck with a long
# slide ramp, a stepped spire, a climbing wall, grassy slopes, floating islands, jump pads, and mountains and a castle on the horizon.

const Toon := preload("res://scripts/toon.gd")

const GRASS := Color("86c95e")
const GRASS2 := Color("69b453")
const STONE := Color("d8c29e")
const STONE2 := Color("c2a77f")
const WALL := Color("efe2c8")
const WOOD := Color("7b4a33")
const WINDOW := Color("3c5d9e")
const ROOFS := [Color("d0483f"), Color("3f95a0"), Color("3d4f86"), Color("e08a3a")]
const TOWER := Color("c9b89b")
const PAD := Color("ffd34d")
const TRUNK := Color("7c5236")
const LEAVES := [Color("58ad5c"), Color("7cc76a"), Color("f4a9c6")]
const MOUNT := Color("8ea6d3")
const SNOW := Color("f4f6ff")
const CASTLE := Color("ece4d6")
const CASTLE_ROOF := Color("4061b3")
const WATER := Color("5fb6d6")
const SAND := Color("f1dfae")
const SAND2 := Color("e3cc95")
const ISLAND_R := 232.0
const SEA_Y := -0.5
const WATER_SHADER := preload("res://shaders/water.gdshader")

var sea_near: MeshInstance3D
var sea_far: MeshInstance3D
var sea_mat_far: ShaderMaterial

# for the minimap: footprints [PackedVector2Array, kind], circles [centre, radius, kind], blips [position, colour]
var map_polys: Array = []
var map_circles: Array = []
var blips: Array = []
var rng := RandomNumberGenerator.new()
var keep_clear: Array[Rect2] = []

var solid_body: StaticBody3D
var batches := {}
var batch_mats := {}

func _ready() -> void:
	rng.seed = 7
	solid_body = StaticBody3D.new()
	add_child(solid_body)
	_build()
	_flush()

func _build() -> void:
	# the island: grass to 232 m, a sand beach falling under the sea, and the ocean all round
	cyl(Vector3(0, -0.5, 0), ISLAND_R, ISLAND_R, 1.0, GRASS, false, {"pattern": 1.0, "pattern_color": GRASS2, "pattern_scale": 0.07, "outline": false, "noshadow": true}, 128)
	var gb := StaticBody3D.new()                                   # the ground's collider is thick, so nothing falls through on a slow frame
	gb.position = Vector3(0, -10.0, 0)
	var gcs := CollisionShape3D.new()
	gcs.shape = frustum_shape(ISLAND_R, ISLAND_R, 20.0, 48)
	gb.add_child(gcs)
	add_child(gb)
	cyl(Vector3(0, -2.02, 0), ISLAND_R, 262.0, 4.0, SAND, true, {"pattern": 1.0, "pattern_color": SAND2, "pattern_scale": 0.2, "outline": false, "noshadow": true}, 128)
	cyl(Vector3(0, -24.0, 0), 262.0, 262.0, 40.0, SAND2, true, {"outline": false, "noshadow": true}, 128)
	_ocean()
	# plaza, paths and fountain
	cyl(Vector3(0, -0.08, 0), 17.0, 17.0, 0.2, STONE, true, {"pattern": 1.0, "pattern_color": STONE2, "pattern_scale": 0.35, "outline": false, "noshadow": true}, 64)
	for d in [Vector3(0, 0, 1), Vector3(1, 0, 0), Vector3(-1, 0, 0), Vector3(0, 0, -1)]:
		var c: Vector3 = d * 45.0
		var size := Vector3(5, 0.02, 60) if d.x == 0.0 else Vector3(60, 0.02, 5)
		_foot(Vector3(c.x, 0, c.z), size, Basis(), "road")
		box(Vector3(c.x, -0.09, c.z), size + Vector3(0, 0.2, 0), STONE, Basis(), false, {"pattern": 1.0, "pattern_color": STONE2, "pattern_scale": 0.35, "outline": false, "noshadow": true})
	cyl(Vector3(0, 0.4, 0), 3.2, 3.4, 0.8, STONE2, true)
	cyl(Vector3(0, 0.62, 0), 2.8, 2.8, 0.4, WATER, false, {"emission": 0.25, "outline": false, "rim": 0.0, "ripple": 0.12, "spec": 1.0})
	cyl(Vector3(0, 1.6, 0), 0.35, 0.45, 2.4, STONE, true)
	sphere(Vector3(0, 3.0, 0), 0.6, GOLD_COL(), false)
	keep_clear.append(Rect2(-20, -20, 40, 40))
	# houses round the plaza, fronts to the fountain
	var hts := [2.6, 3.0, 4.4, 2.8, 3.3, 2.6, 4.8, 3.0]
	var angs := [30, 60, 120, 150, 210, 240, 300, 330]
	for i in angs.size():
		var a := deg_to_rad(float(angs[i]))
		var c := Vector3(cos(a), 0, sin(a)) * 27.0
		house(c, atan2(c.x, c.z), 7.0 + (i % 3), 6.0 + (i % 2) * 1.5, hts[i], ROOFS[i % ROOFS.size()])
	# sky deck and its slide ramp down to the plaza
	box(Vector3(0, 9.7, -50), Vector3(12, 0.6, 12), TOWER, Basis(), true)
	for sx in [-1, 1]:
		for sz in [-1, 1]:
			box(Vector3(5.2 * sx, 4.7, -50 + 5.2 * sz), Vector3(1, 9.4, 1), TOWER, Basis(), true)
	ramp(Vector3(0, 10.0, -44), Vector3(0, 0.0, -19), 6.0, STONE)
	pad(Vector3(10, 0, -50), Vector3(-5.0, 21.0, 0))
	keep_clear.append(Rect2(-8, -58, 24, 40))
	# the stepped spire: mantle up three tiers, then slide back down its ramp
	box(Vector3(32, 1.5, -32), Vector3(9, 3, 9), TOWER, Basis(), true)
	box(Vector3(32, 4.5, -33), Vector3(6.5, 3, 6.5), TOWER, Basis(), true)
	box(Vector3(32, 7.5, -33.5), Vector3(4.5, 3, 4.5), TOWER, Basis(), true)
	cyl(Vector3(32, 11.5, -34.5), 0.0, 1.6, 5.0, ROOFS[2], false)
	ramp(Vector3(32, 9.0, -31.25), Vector3(32, 0.0, -8), 5.0, STONE)
	keep_clear.append(Rect2(24, -40, 18, 34))
	# a climbing wall: each block a little taller
	var hs := [1.2, 2.2, 3.2, 4.4, 5.6, 7.0]
	for i in hs.size():
		box(Vector3(-24, hs[i] * 0.5, -10 + i * 3.2), Vector3(1.6, hs[i], 2.8), TOWER, Basis(), true)
	keep_clear.append(Rect2(-28, -14, 8, 24))
	# grassy slopes to slide down, both falling toward the town
	wedge(Vector3(-55, 0, 12), Vector3(40, 8, 26), 0.0, GRASS)
	wedge(Vector3(-20, 0, 60), Vector3(44, 16, 20), PI * 0.5, GRASS)
	keep_clear.append(Rect2(-77, -2, 46, 28))
	keep_clear.append(Rect2(-32, 36, 24, 50))
	# floating islands climbing east, a pad on the last one sends you home
	for i in 8:
		var p := Vector3(42 + i * 3.7, 0.7 + i * 0.95, 12 - i * 1.6)
		island(p, 1.6 if i < 7 else 4.5)
	tree(Vector3(42 + 7 * 3.7 + 1.5, 0.7 + 7 * 0.95, 12 - 7 * 1.6 - 1.0), 0.8, 2)
	pad(Vector3(42 + 7 * 3.7 - 1.8, 0.7 + 7 * 0.95, 12 - 7 * 1.6 + 1.2), Vector3(-18.0, 13.0, 3.0))
	keep_clear.append(Rect2(38, -4, 36, 20))
	# arches over the south road
	for z in [34.0, 44.0]:
		for sx in [-1, 1]:
			box(Vector3(3.6 * sx, 2.6, z), Vector3(1.1, 5.2, 1.1), TOWER, Basis(), true)
		box(Vector3(0, 5.6, z), Vector3(9.4, 0.9, 1.6), TOWER, Basis(), true)
		box(Vector3(0, 6.15, z), Vector3(9.8, 0.2, 1.8), ROOFS[0], Basis(), true)
	# trees
	for i in 160:
		var a := rng.randf() * TAU
		var r := rng.randf_range(22.0, 140.0)
		var p := Vector3(cos(a) * r, 0, sin(a) * r)
		if absf(p.x) < 5.0 or absf(p.z) < 5.0 or _blocked(p):
			continue
		tree(p, rng.randf_range(0.8, 1.4), 2 if r < 45.0 and rng.randf() < 0.5 else rng.randi() % 2)
	# horizon: mountains and a castle
	for i in 26:
		var a := float(i) / 26.0 * TAU + rng.randf() * 0.2
		var r := rng.randf_range(640.0, 820.0)
		var h := rng.randf_range(120.0, 260.0)
		var w := minf(h * rng.randf_range(0.9, 1.4), r - 460.0)     # the foot stays well out at sea
		var base := Vector3(cos(a) * r, 0, sin(a) * r)
		cyl(base + Vector3(0, h * 0.5, 0), 0.0, w, h, MOUNT, false, {"width": 2.5, "rim": 0.2, "noshadow": true})
		cyl(base + Vector3(0, h * 0.84, 0), 0.0, w * 0.32 + 0.5, h * 0.32, SNOW, false, {"width": 2.5, "noshadow": true})
	castle(Vector3(0, 0, -185))
	blips = [[Vector2(0, -50), Color("f0c419"), "Sky deck"], [Vector2(32, -33), Color("a970ff"), "Spire"], [Vector2(-24, -2), Color("ff8a2a"), "Climbing wall"],
		[Vector2(68, 0), Color("38d6e0"), "Islands"], [Vector2(0, -185), Color("5a8cff"), "Castle"], [Vector2(0, 0), Color("ffffff"), "Plaza"]]

# two sheets of the same water: a finely divided one that follows the camera (the waves move its vertices) and a coarse one to the horizon
func _ocean() -> void:
	var pm := PlaneMesh.new()
	pm.size = Vector2(480, 480)
	pm.subdivide_width = 239
	pm.subdivide_depth = 239
	var mn := ShaderMaterial.new()
	mn.shader = WATER_SHADER
	sea_near = MeshInstance3D.new()
	sea_near.mesh = pm
	sea_near.material_override = mn
	sea_near.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	sea_near.position.y = SEA_Y
	sea_near.extra_cull_margin = 4.0
	add_child(sea_near)
	var pf := PlaneMesh.new()
	pf.size = Vector2(6000, 6000)
	pf.subdivide_width = 40
	pf.subdivide_depth = 40
	sea_mat_far = ShaderMaterial.new()
	sea_mat_far.shader = WATER_SHADER
	sea_mat_far.set_shader_parameter("far", true)
	sea_far = MeshInstance3D.new()
	sea_far.mesh = pf
	sea_far.material_override = sea_mat_far
	sea_far.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	sea_far.position.y = SEA_Y
	add_child(sea_far)

func _process(_dt: float) -> void:
	var cam := get_viewport().get_camera_3d()
	if cam == null or sea_near == null:
		return
	var c := cam.global_position
	var sx := floorf(c.x / 4.0) * 4.0
	var sz := floorf(c.z / 4.0) * 4.0
	sea_near.position = Vector3(sx, SEA_Y, sz)
	sea_far.position = Vector3(sx, SEA_Y, sz)
	sea_mat_far.set_shader_parameter("near_centre", Vector2(sx, sz))

# collision hulls from their corner points (the mesh helpers need mesh data the headless test does not have)
func prism_shape(size: Vector3, ltr: float) -> ConvexPolygonShape3D:
	var hx := size.x * 0.5
	var hy := size.y * 0.5
	var hz := size.z * 0.5
	var ax := -hx + size.x * ltr
	var pts := PackedVector3Array()
	for z in [-hz, hz]:
		pts.append(Vector3(-hx, -hy, z))
		pts.append(Vector3(hx, -hy, z))
		pts.append(Vector3(ax, hy, z))
	var c := ConvexPolygonShape3D.new()
	c.points = pts
	return c

func frustum_shape(top: float, bottom: float, h: float, segs: int) -> ConvexPolygonShape3D:
	var pts := PackedVector3Array()
	var n := mini(segs, 48)
	for i in n:
		var a := TAU * float(i) / float(n)
		pts.append(Vector3(cos(a) * bottom, -h * 0.5, sin(a) * bottom))
		if top > 0.001:
			pts.append(Vector3(cos(a) * top, h * 0.5, sin(a) * top))
	if top <= 0.001:
		pts.append(Vector3(0, h * 0.5, 0))
	var c := ConvexPolygonShape3D.new()
	c.points = pts
	return c

func GOLD_COL() -> Color:
	return Color("e0ad4a")

func _blocked(p: Vector3) -> bool:
	for r in keep_clear:
		if r.grow(3.0).has_point(Vector2(p.x, p.z)):
			return true
	return false

# Static scenery is merged: every piece goes into a batch per material and 80 m chunk, with its colour in the vertices and, for boxes,
# the outline push direction in UV/UV2. One mesh and one outline mesh per batch instead of two draws per piece. Collision shapes all
# hang off a single static body. Animated or glowing pieces (the fountain water, jump pads) stay separate.
func _place(mesh: PrimitiveMesh, pos: Vector3, basis: Basis, col: Color, box_mode: bool, opts: Dictionary, shape: Shape3D) -> void:
	var xf := Transform3D(basis, pos)
	if shape:
		var cs := CollisionShape3D.new()
		cs.shape = shape
		cs.transform = xf
		solid_body.add_child(cs)
	if opts.has("emission") or opts.has("ripple"):
		var mi := MeshInstance3D.new()
		mi.mesh = mesh
		mi.material_override = Toon.mat(col, box_mode, opts)
		mi.transform = xf
		add_child(mi)
		return
	var chunk := "far" if Vector2(pos.x, pos.z).length() > 300.0 else "%d,%d" % [int(floorf(pos.x / 80.0)), int(floorf(pos.z / 80.0))]
	var mopts := opts.duplicate()
	var shadow: bool = not mopts.get("noshadow", false)
	mopts.erase("noshadow")
	var key := str(mopts) + "|" + chunk + "|" + str(shadow)
	if not batches.has(key):
		var st0 := SurfaceTool.new()
		st0.begin(Mesh.PRIMITIVE_TRIANGLES)
		batches[key] = [st0, mopts, shadow, 0]
	var b: Array = batches[key]
	var a := mesh.get_mesh_arrays()
	var vs: PackedVector3Array = a[Mesh.ARRAY_VERTEX]
	var n := vs.size()
	var cols := PackedColorArray()
	cols.resize(n)
	cols.fill(col)                                   # Godot converts vertex colours from sRGB itself
	var uv := PackedVector2Array()
	uv.resize(n)
	var uv2 := PackedVector2Array()
	uv2.resize(n)
	if box_mode:                                      # outline direction for closed box edges, in world space
		for k in n:
			var d: Vector3 = basis * vs[k].sign()
			uv[k] = Vector2(d.x, d.y)
			uv2[k] = Vector2(d.z, 1.0)
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = vs
	arr[Mesh.ARRAY_NORMAL] = a[Mesh.ARRAY_NORMAL]
	arr[Mesh.ARRAY_COLOR] = cols
	arr[Mesh.ARRAY_TEX_UV] = uv
	arr[Mesh.ARRAY_TEX_UV2] = uv2
	arr[Mesh.ARRAY_INDEX] = a[Mesh.ARRAY_INDEX]
	var tmp := ArrayMesh.new()
	tmp.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	(b[0] as SurfaceTool).append_from(tmp, 0, xf)
	b[3] += n

func _flush() -> void:
	for key in batches:
		var b: Array = batches[key]
		var mesh: ArrayMesh = (b[0] as SurfaceTool).commit()
		var opts: Dictionary = b[1]
		var mk := str(opts)
		if not batch_mats.has(mk):
			var m := ShaderMaterial.new()
			m.shader = Toon.TOON
			m.set_shader_parameter("use_vcol", true)
			for k in opts:
				if k != "outline" and k != "width":
					m.set_shader_parameter(k, opts[k])
			var o: ShaderMaterial = null
			if opts.get("outline", true):
				o = ShaderMaterial.new()
				o.shader = Toon.OUTLINE
				o.set_shader_parameter("attr_dir", true)
				o.set_shader_parameter("width_px", opts.get("width", 2.0))
			batch_mats[mk] = [m, o]
		var mats: Array = batch_mats[mk]
		var mi := MeshInstance3D.new()
		mi.mesh = mesh
		mi.material_override = mats[0]
		if not b[2]:
			mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(mi)
		if mats[1]:
			var ol := MeshInstance3D.new()                 # the outline: same mesh, never in the shadow pass
			ol.mesh = mesh
			ol.material_override = mats[1]
			ol.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			add_child(ol)
	batches.clear()

func box(pos: Vector3, size: Vector3, col: Color, basis := Basis(), solid := true, opts := {}) -> void:
	var m := BoxMesh.new()
	m.size = size
	var sh: Shape3D = null
	if solid:
		var bs := BoxShape3D.new()
		bs.size = size
		sh = bs
		if size.x * size.z > 1.2 and pos.y < 40.0:
			_foot(pos, size, basis, "building")
	_place(m, pos, basis, col, true, opts, sh)

func _foot(pos: Vector3, size: Vector3, basis: Basis, kind: String) -> void:
	var pts := PackedVector2Array()
	for c in [Vector3(-1, 0, -1), Vector3(1, 0, -1), Vector3(1, 0, 1), Vector3(-1, 0, 1)]:
		var w: Vector3 = pos + basis * (c * size * 0.5)
		pts.append(Vector2(w.x, w.z))
	map_polys.append([pts, kind])

func cyl(pos: Vector3, top: float, bottom: float, h: float, col: Color, solid := true, opts := {}, segs := 24) -> void:
	var m := CylinderMesh.new()
	m.top_radius = top
	m.bottom_radius = bottom
	m.height = h
	m.radial_segments = segs
	m.rings = 1
	var sh: Shape3D = null
	if solid and maxf(top, bottom) >= 1.0 and maxf(top, bottom) < 100.0:
		map_circles.append([Vector2(pos.x, pos.z), maxf(top, bottom), "road" if h < 0.45 else "building"])
	if solid:
		if is_equal_approx(top, bottom):
			var cs := CylinderShape3D.new()
			cs.radius = top
			cs.height = h
			sh = cs
		else:
			sh = frustum_shape(top, bottom, h, segs)
	_place(m, pos, Basis(), col, false, opts, sh)

func sphere(pos: Vector3, r: float, col: Color, solid := false, opts := {}) -> void:
	var m := SphereMesh.new()
	m.radius = r
	m.height = r * 2.0
	m.radial_segments = 14
	m.rings = 7
	var sh: Shape3D = null
	if solid:
		var ss := SphereShape3D.new()
		ss.radius = r
		sh = ss
	_place(m, pos, Basis(), col, false, opts, sh)

# a wedge whose slope falls from its high back edge; rot turns it about the vertical
func wedge(pos: Vector3, size: Vector3, rot: float, col: Color) -> void:
	var m := PrismMesh.new()
	m.size = size
	m.left_to_right = 0.0
	var b := Basis(Vector3.UP, rot)
	_foot(pos, size, b, "hill")
	_place(m, pos + Vector3(0, size.y * 0.5, 0), b, col, true, {"pattern": 1.0, "pattern_color": GRASS2, "pattern_scale": 0.07}, prism_shape(size, 0.0))

func ramp(top: Vector3, bottom: Vector3, width: float, col: Color) -> void:
	var d := bottom - top
	var b := Basis.looking_at(d, Vector3.UP)
	var size := Vector3(width, 0.6, d.length() + 0.4)
	box((top + bottom) * 0.5 - b.y * 0.3, size, col, b, true, {"pattern": 1.0, "pattern_color": STONE2, "pattern_scale": 0.35})
	for s in [-1.0, 1.0]:
		box((top + bottom) * 0.5 + b.x * s * (width * 0.5 + 0.15) + b.y * 0.05, Vector3(0.3, 0.5, d.length() + 0.4), WOOD, b, true)

func house(c: Vector3, yaw: float, w: float, d: float, h: float, roof: Color) -> void:
	var b := Basis(Vector3.UP, yaw)
	box(c + Vector3(0, h * 0.5, 0), Vector3(w, h, d), WALL, b, true)
	var rh := w * 0.28
	var rm := PrismMesh.new()
	rm.size = Vector3(w + 0.8, rh, d + 0.8)
	_place(rm, c + Vector3(0, h + rh * 0.5, 0), b, roof, true, {}, prism_shape(rm.size, 0.5))
	for sx in [-1.0, 1.0]:
		for sz in [-1.0, 1.0]:
			box(c + b * Vector3(sx * (w * 0.5 - 0.12), h * 0.5, sz * (d * 0.5 - 0.12)), Vector3(0.34, h, 0.34), WOOD, b, false)
	for sz in [-1.0, 1.0]:
		box(c + b * Vector3(0, h - 0.15, sz * (d * 0.5 + 0.02)), Vector3(w, 0.25, 0.1), WOOD, b, false)
		for wx in [-0.28, 0.28]:
			if sz < 0.0 and wx < 0.0:
				continue
			box(c + b * Vector3(wx * w, h * 0.58, sz * (d * 0.5 + 0.03)), Vector3(0.9, 1.0, 0.08), WINDOW, b, false)
	box(c + b * Vector3(-0.22 * w, 0.95, -(d * 0.5 + 0.03)), Vector3(1.1, 1.9, 0.08), WOOD, b, false)
	box(c + b * Vector3(0.0, h + rh + 0.3, d * 0.2), Vector3(0.5, 1.2, 0.5), WALL, b, false)
	keep_clear.append(Rect2(c.x - w, c.z - w, w * 2.0, w * 2.0))

func island(p: Vector3, r: float) -> void:
	cyl(p + Vector3(0, 0.25, 0), r, r, 0.5, GRASS, true, {"pattern": 1.0, "pattern_color": GRASS2, "pattern_scale": 0.3})
	cyl(p + Vector3(0, -0.8 - r * 0.4, 0), r * 0.95, 0.15, 1.6 + r * 0.8, STONE2, false, {}, 9)

func pad(p: Vector3, launch: Vector3) -> void:
	cyl(p + Vector3(0, 0.06, 0), 1.6, 1.7, 0.12, Color("3a3150"), true)
	cyl(p + Vector3(0, 0.14, 0), 1.25, 1.25, 0.06, PAD, false, {"emission": 0.7, "outline": false})
	var a := Area3D.new()
	a.position = p + Vector3(0, 0.6, 0)
	var cs := CollisionShape3D.new()
	var sh := CylinderShape3D.new()
	sh.radius = 1.3
	sh.height = 1.0
	cs.shape = sh
	a.add_child(cs)
	add_child(a)
	a.body_entered.connect(func(body) -> void:
		if body.has_method("launch"):
			body.launch(launch))

func tree(p: Vector3, s: float, kind: int) -> void:
	cyl(p + Vector3(0, 1.4 * s, 0), 0.2 * s, 0.32 * s, 2.8 * s, TRUNK, true)
	var leaf: Color = LEAVES[kind]
	sphere(p + Vector3(0, 3.5 * s, 0), 1.7 * s, leaf)
	sphere(p + Vector3(0.9 * s, 3.0 * s, 0.4 * s), 1.1 * s, leaf)
	sphere(p + Vector3(-0.7 * s, 3.2 * s, -0.6 * s), 1.2 * s, leaf)
	sphere(p + Vector3(0.1 * s, 4.6 * s, 0.1 * s), 1.0 * s, leaf)

func castle(c: Vector3) -> void:
	box(c + Vector3(0, 9, 0), Vector3(70, 18, 30), CASTLE, Basis(), true, {"width": 2.5})
	box(c + Vector3(0, 24, -4), Vector3(26, 14, 18), CASTLE, Basis(), true, {"width": 2.5})
	var roof := PrismMesh.new()
	roof.size = Vector3(28, 10, 20)
	_place(roof, c + Vector3(0, 36, -4), Basis(), CASTLE_ROOF, true, {"width": 2.5}, null)
	for t in [[-35.0, 15.0, 6.0, 34.0], [35.0, 15.0, 6.0, 34.0], [-35.0, -15.0, 6.0, 30.0], [35.0, -15.0, 6.0, 30.0], [0.0, -4.0, 5.0, 52.0], [-14.0, 10.0, 4.0, 40.0], [14.0, 10.0, 4.0, 40.0]]:
		var tp := c + Vector3(t[0], 0, t[1])
		cyl(tp + Vector3(0, t[3] * 0.5, 0), t[2], t[2], t[3], CASTLE, true, {"width": 2.5})
		cyl(tp + Vector3(0, t[3] + t[2] * 1.3, 0), 0.0, t[2] * 1.3, t[2] * 2.6, CASTLE_ROOF, false, {"width": 2.5})
