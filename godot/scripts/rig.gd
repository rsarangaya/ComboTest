extends Node3D
# The player character, an original design built from smooth cel-shaded shapes (tubes from meshgen.gd, no boxes): messy dark-brown hair with a short ponytail, a teal bomber
# jacket with mustard trim over a white shirt, red headphones round the neck, charcoal cargo pants and white sneakers with red soles.
# Poses are blended procedurally from the movement state.

const Toon := preload("res://scripts/toon.gd")
const P := preload("res://scripts/player.gd")
const MG := preload("res://scripts/meshgen.gd")

const SKIN := Color("f2cfb6")
const HAIR := Color("3a2824")
const HAIR_LT := Color("5b3f36")
const JACKET := Color("2c8c80")
const JACKET_DK := Color("1f6b62")
const TRIM := Color("f0bb45")
const SHIRT := Color("f5f2ea")
const PANTS := Color("2e3039")
const SHOE := Color("f4f3ee")
const SOLE := Color("d8413a")
const PHONES := Color("e2463d")
const EYE := Color("7a4a2a")

var player
var hips: Node3D
var torso: Node3D
var head: Node3D
var thigh: Array[Node3D] = []
var shin: Array[Node3D] = []
var uarm: Array[Node3D] = []
var farm: Array[Node3D] = []
var phase := 0.0
var face := 0.0
var t := 0.0
var started := false

func _ready() -> void:
	top_level = true
	hips = _pivot(self, Vector3(0, 0.95, 0))
	torso = _pivot(hips, Vector3(0, 0.02, 0))
	# jacket: a smooth tube, narrow at the waist, broad at the shoulders, with the shirt showing down the open front and a patch on the back
	var jacket := MG.tube(PackedVector3Array([Vector3(0, -0.03, 0), Vector3(0, 0.12, 0), Vector3(0, 0.3, 0.005), Vector3(0, 0.44, 0), Vector3(0, 0.5, 0)]),
		[Vector2(0.158, 0.115), Vector2(0.15, 0.11), Vector2(0.168, 0.116), Vector2(0.182, 0.118), Vector2(0.145, 0.098)], 20, Vector3(1, 0, 0), false, true)
	_mesh(torso, jacket, JACKET, Vector3.ZERO, {"panel1_rect": Vector4(-0.05, 0.05, 0.03, 0.52), "panel1_side": -1.0, "panel1_color": SHIRT,
		"panel2_rect": Vector4(-0.065, 0.065, 0.25, 0.38), "panel2_side": 1.0, "panel2_color": TRIM})
	_mesh(torso, MG.tube(PackedVector3Array([Vector3(0, -0.02, 0), Vector3(0, 0.06, 0)]), [Vector2(0.163, 0.122), Vector2(0.161, 0.12)], 20, Vector3(1, 0, 0), false, false), TRIM, Vector3.ZERO)
	_mesh(hips, MG.tube(PackedVector3Array([Vector3(0, -0.14, 0), Vector3(0, -0.03, 0)]), [Vector2(0.15, 0.105), Vector2(0.148, 0.104)], 18, Vector3(1, 0, 0), true, false), PANTS, Vector3.ZERO)
	var collar := TorusMesh.new()
	collar.inner_radius = 0.085
	collar.outer_radius = 0.135
	collar.rings = 20
	collar.ring_segments = 8
	var cm := _mesh(torso, collar, JACKET_DK, Vector3(0, 0.5, 0.005))
	cm.scale = Vector3(1.0, 0.7, 0.85)
	var hood := _mesh(torso, _sphere(0.11), JACKET_DK, Vector3(0, 0.45, 0.115))
	hood.scale = Vector3(1.3, 0.75, 0.7)
	var ring := TorusMesh.new()
	ring.inner_radius = 0.1
	ring.outer_radius = 0.122
	ring.rings = 24
	ring.ring_segments = 8
	_mesh(torso, ring, PHONES, Vector3(0, 0.56, 0.01))
	for s in [-1.0, 1.0]:
		var cup := _mesh(torso, _cyl(0.048, 0.048, 0.035), PHONES, Vector3(0.115 * s, 0.57, -0.03))
		cup.rotation.z = PI * 0.5
		var pad := _mesh(torso, _cyl(0.036, 0.036, 0.04), Color("2a2a30"), Vector3(0.1 * s, 0.57, -0.03))
		pad.rotation.z = PI * 0.5
	head = _pivot(torso, Vector3(0, 0.53, 0))
	head.scale = Vector3.ONE * 1.14                    # anime proportions: a slightly bigger head
	_mesh(head, MG.limb(Vector3(0, -0.02, 0), Vector3(0, 0.1, 0), 0.048, 0.045, 12), SKIN, Vector3.ZERO)
	var face := _mesh(head, _head_mesh(0.145), SKIN, Vector3(0, 0.19, 0), {"face": true, "iris_color": EYE, "brow_color": HAIR})
	face.scale = Vector3(1.0, 1.08, 1.04)
	for s in [-1.0, 1.0]:
		var ear := _mesh(head, _sphere(0.035), SKIN, Vector3(0.142 * s, 0.18, 0.01))
		ear.scale = Vector3(0.45, 0.9, 0.7)
	var cap := _mesh(head, _sphere(0.155), HAIR, Vector3(0, 0.225, 0.022))
	cap.scale = Vector3(1.03, 0.94, 1.04)
	# locks: [start, direction, length, width, droop]; a side-swept fringe, messy crown, layers at the back and a ponytail
	var locks := [[Vector3(-0.09, 0.29, -0.1), Vector3(-0.25, -0.3, -1), 0.15, 0.05, 0.9], [Vector3(-0.03, 0.31, -0.11), Vector3(-0.1, -0.35, -1), 0.17, 0.052, 0.9],
		[Vector3(0.04, 0.31, -0.11), Vector3(0.2, -0.4, -1), 0.16, 0.05, 0.9], [Vector3(0.1, 0.28, -0.09), Vector3(0.5, -0.5, -0.85), 0.14, 0.045, 0.9],
		[Vector3(0.13, 0.23, -0.04), Vector3(0.5, -0.7, -0.3), 0.17, 0.048, 0.7], [Vector3(-0.13, 0.23, -0.04), Vector3(-0.5, -0.7, -0.3), 0.17, 0.048, 0.7],
		[Vector3(0, 0.36, 0.0), Vector3(0.1, 0.8, 0.6), 0.14, 0.055, 0.8], [Vector3(0.07, 0.35, 0.03), Vector3(0.6, 0.6, 0.6), 0.13, 0.05, 0.9],
		[Vector3(-0.07, 0.35, 0.03), Vector3(-0.6, 0.6, 0.6), 0.13, 0.05, 0.9], [Vector3(0, 0.26, 0.14), Vector3(0, -0.2, 1), 0.17, 0.06, 0.7],
		[Vector3(0.09, 0.25, 0.12), Vector3(0.5, -0.3, 0.9), 0.15, 0.055, 0.7], [Vector3(-0.09, 0.25, 0.12), Vector3(-0.5, -0.3, 0.9), 0.15, 0.055, 0.7]]
	for l in locks:
		_mesh(head, MG.lock(l[0], l[1], l[2], l[3], l[4]), HAIR, Vector3.ZERO)
	var tail := MG.tube(PackedVector3Array([Vector3(0, 0.2, 0.15), Vector3(0, 0.18, 0.22), Vector3(0, 0.1, 0.27), Vector3(0, -0.02, 0.28), Vector3(0, -0.12, 0.26)]),
		[Vector2(0.045, 0.04), Vector2(0.055, 0.045), Vector2(0.05, 0.042), Vector2(0.035, 0.03), Vector2(0.004, 0.004)], 10, Vector3(1, 0, 0), true, false)
	_mesh(head, tail, HAIR_LT, Vector3.ZERO)
	var tie := _mesh(head, _sphere(0.03), PHONES, Vector3(0, 0.2, 0.16))
	tie.scale = Vector3(1.3, 1.0, 0.8)
	for s in [-1.0, 1.0]:
		var th := _pivot(hips, Vector3(0.088 * s, -0.04, 0))
		_mesh(th, MG.limb(Vector3(0, 0.02, 0), Vector3(0, -0.45, 0), 0.088, 0.064, 16), PANTS, Vector3.ZERO)
		var pocket := _mesh(th, _sphere(0.05), PANTS, Vector3(0.075 * s, -0.24, 0.0))
		pocket.scale = Vector3(0.5, 1.2, 0.95)
		var sh := _pivot(th, Vector3(0, -0.45, 0))
		_mesh(sh, MG.limb(Vector3(0, 0.02, 0), Vector3(0, -0.4, 0), 0.064, 0.052, 16), PANTS, Vector3.ZERO)
		var shoe := MG.tube(PackedVector3Array([Vector3(0, -0.43, 0.05), Vector3(0, -0.425, -0.03), Vector3(0, -0.435, -0.12)]),
			[Vector2(0.052, 0.05), Vector2(0.056, 0.048), Vector2(0.048, 0.036)], 14)
		_mesh(sh, shoe, SHOE, Vector3.ZERO)
		var sole := MG.tube(PackedVector3Array([Vector3(0, -0.47, 0.06), Vector3(0, -0.47, -0.04), Vector3(0, -0.468, -0.135)]),
			[Vector2(0.056, 0.016), Vector2(0.06, 0.016), Vector2(0.05, 0.014)], 14)
		_mesh(sh, sole, SOLE, Vector3.ZERO)
		thigh.append(th)
		shin.append(sh)
		var ua := _pivot(torso, Vector3(0.19 * s, 0.44, 0))
		_mesh(ua, _sphere(0.068), JACKET, Vector3(0, 0.0, 0))
		_mesh(ua, MG.limb(Vector3(0, 0.0, 0), Vector3(0, -0.28, 0), 0.064, 0.054, 14), JACKET, Vector3.ZERO)
		var fa := _pivot(ua, Vector3(0, -0.28, 0))
		_mesh(fa, MG.limb(Vector3(0, 0.01, 0), Vector3(0, -0.21, 0), 0.054, 0.047, 14), JACKET, Vector3.ZERO)
		_mesh(fa, MG.limb(Vector3(0, -0.19, 0), Vector3(0, -0.235, 0), 0.052, 0.05, 14), TRIM, Vector3.ZERO)
		var hand := MG.tube(PackedVector3Array([Vector3(0, -0.245, 0), Vector3(0, -0.29, -0.006), Vector3(0, -0.315, -0.01)]),
			[Vector2(0.026, 0.038), Vector2(0.028, 0.042), Vector2(0.022, 0.034)], 12, Vector3(0, 0, 1))
		_mesh(fa, hand, SKIN, Vector3.ZERO)
		var thumb := _mesh(fa, _sphere(0.017), SKIN, Vector3(-0.018 * s, -0.27, -0.03))
		thumb.scale = Vector3(1.0, 1.5, 1.0)
		uarm.append(ua)
		farm.append(fa)

# the head: a sphere narrowed below the cheekbones into a jaw and a slightly pointed chin
func _head_mesh(rad: float) -> ArrayMesh:
	var a := _sphere(rad).get_mesh_arrays()
	var vs: PackedVector3Array = a[Mesh.ARRAY_VERTEX]
	var ns: PackedVector3Array = a[Mesh.ARRAY_NORMAL]
	for i in vs.size():
		var p := vs[i]
		var low := clampf(-p.y / rad, 0.0, 1.0)            # 0 at the middle, 1 at the chin
		var k := 1.0 - 0.5 * pow(low, 1.4)
		p.x *= k
		p.z *= 1.0 - 0.12 * low * low
		if p.z < 0.0:
			p.z -= 0.02 * low * (1.0 - absf(p.x) / rad)      # the chin comes forward a little
		p.y *= 1.0 + 0.18 * low
		vs[i] = p
		var n := ns[i]
		ns[i] = Vector3(n.x / k, n.y + 0.25 * low * (1.0 - absf(n.y)), n.z).normalized()
	a[Mesh.ARRAY_VERTEX] = vs
	a[Mesh.ARRAY_NORMAL] = ns
	a[Mesh.ARRAY_TANGENT] = null
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a)
	return m

func _pivot(parent: Node3D, at: Vector3) -> Node3D:
	var n := Node3D.new()
	n.position = at
	parent.add_child(n)
	return n

func _mesh(parent: Node3D, mesh: Mesh, col: Color, at: Vector3, extra := {}) -> MeshInstance3D:
	var m := MeshInstance3D.new()
	m.mesh = mesh
	var opts := {"width": 1.6, "rim": 0.6}
	opts.merge(extra, true)
	m.material_override = Toon.mat(col, false, opts)
	m.position = at
	parent.add_child(m)
	return m

func _box(x: float, y: float, z: float) -> BoxMesh:
	var b := BoxMesh.new()
	b.size = Vector3(x, y, z)
	return b

func _sphere(r: float, h := -1.0) -> SphereMesh:
	var s := SphereMesh.new()
	s.radius = r
	s.height = r * 2.0 if h < 0.0 else h
	s.radial_segments = 24
	s.rings = 14
	return s

func _capsule(r: float, h: float) -> CapsuleMesh:
	var c := CapsuleMesh.new()
	c.radius = r
	c.height = h
	c.radial_segments = 12
	c.rings = 4
	return c

func _cyl(top: float, bottom: float, h: float) -> CylinderMesh:
	var c := CylinderMesh.new()
	c.top_radius = top
	c.bottom_radius = bottom
	c.height = h
	c.radial_segments = 18
	c.rings = 1
	return c

func _rot(n: Node3D, x: float, z: float, k: float) -> void:
	n.rotation.x = lerp_angle(n.rotation.x, x, k)
	n.rotation.z = lerp_angle(n.rotation.z, z, k)

func _process(dt: float) -> void:
	t += dt
	var pos: Vector3 = player.vis_pos()
	global_position = pos
	var v: Vector3 = player.velocity
	var hs := Vector2(v.x, v.z).length()
	var stn: int = player.st
	if not started:
		started = true
		face = player.yaw
	var want := face
	if stn == P.MANTLE:
		var d: Vector3 = player.m_to - player.m_from
		if Vector2(d.x, d.z).length() > 0.05:
			want = atan2(-d.x, -d.z)
	elif stn == P.CLIMB:
		var wn: Vector3 = player.wall_n
		want = atan2(wn.x, wn.z)
	elif hs > 0.6:
		want = atan2(-v.x, -v.z)
	face = lerp_angle(face, want, 1.0 - exp(-dt * 14.0))
	rotation = Vector3(0, face, 0)
	var k := 1.0 - exp(-dt * 16.0)
	var crouch: float = player.crouch_amt
	var amp := clampf(hs / P.SPRINT, 0.0, 1.25)
	var hy := 0.0
	var lean := 0.0
	var th := [0.0, 0.0]
	var sh := [0.0, 0.0]
	var ua := [0.0, 0.0]
	var uz := [0.0, 0.0]
	var fa := [0.25, 0.25]
	var hd := 0.0
	match stn:
		P.GROUND, P.MANTLE:
			if stn == P.GROUND:
				phase += dt * (2.2 + hs * 1.05)
				var s := sin(phase)
				var c := cos(phase)
				if hs < 0.4:
					s = 0.0
					c = 0.0
					hy = sin(t * 2.0) * 0.008
					uz = [-0.08, 0.08]
				th = [s * 0.95 * amp, -s * 0.95 * amp]
				sh = [-(maxf(0.0, c) * 1.4 * amp + 0.08), -(maxf(0.0, -c) * 1.4 * amp + 0.08)]
				ua = [-s * 0.85 * amp, s * 0.85 * amp]
				fa = [0.3 + amp * 1.1, 0.3 + amp * 1.1]
				uz = [-0.1 - amp * 0.1, 0.1 + amp * 0.1] if hs >= 0.4 else uz
				lean = -0.06 - amp * 0.24
				hy -= absf(c) * 0.05 * amp
				hd = -lean * 0.6
				hy -= crouch * 0.38
				th = [th[0] + crouch * 1.0, th[1] + crouch * 0.6]
				sh = [sh[0] - crouch * 1.6, sh[1] - crouch * 1.4]
				lean -= crouch * 0.3
			else:
				th = [1.3, 0.6]
				sh = [-1.9, -1.0]
				ua = [2.3, 2.1]
				fa = [1.2, 1.2]
				lean = -0.5
				hy = -0.2
		P.SLIDE:
			hy = -0.5
			th = [1.4, 0.55]
			sh = [-0.15, -1.8]
			ua = [-0.5, 0.9]
			uz = [-0.6, 0.3]
			fa = [0.4, 0.8]
			lean = 0.38
			hd = -0.45
		P.AIR:
			var up := clampf(v.y / 6.0, -1.0, 1.0)
			th = [0.75 - up * 0.2, -0.15]
			sh = [-1.3, -0.6 - maxf(up, 0.0) * 0.5]
			ua = [0.4 + up * 0.5, -0.3 + up * 0.4]
			uz = [-0.55, 0.55]
			fa = [0.6, 0.6]
			lean = -0.12
		P.CLIMB:
			phase += dt * 11.0
			var s2 := sin(phase)
			ua = [2.7 + s2 * 0.45, 2.7 - s2 * 0.45]
			fa = [0.5, 0.5]
			th = [0.9 + s2 * 0.5, 0.9 - s2 * 0.5]
			sh = [-1.2, -1.2]
			lean = -0.05
			hd = 0.25
	hips.position.y = lerpf(hips.position.y, 0.95 + hy, k)
	_rot(torso, lean, 0.0, k)
	_rot(head, hd, 0.0, k)
	for i in 2:
		_rot(thigh[i], th[i], 0.0, k)
		_rot(shin[i], sh[i], 0.0, k)
		_rot(uarm[i], ua[i], uz[i], k)
		_rot(farm[i], fa[i], 0.0, k)

