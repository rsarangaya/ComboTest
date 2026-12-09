extends Node3D
# The player character, an original design built from cel-shaded shapes: messy dark-brown hair with a short ponytail, a teal bomber
# jacket with mustard trim over a white shirt, red headphones round the neck, charcoal cargo pants and white sneakers with red soles.
# Poses are blended procedurally from the movement state.

const Toon := preload("res://scripts/toon.gd")
const P := preload("res://scripts/player.gd")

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
	_mesh(torso, _box(0.38, 0.5, 0.23), JACKET, Vector3(0, 0.27, 0), true)
	_mesh(torso, _box(0.12, 0.42, 0.02), SHIRT, Vector3(0, 0.28, -0.117), true)
	_mesh(torso, _box(0.39, 0.07, 0.24), TRIM, Vector3(0, 0.04, 0), true)
	_mesh(torso, _box(0.13, 0.13, 0.02), TRIM, Vector3(0, 0.33, 0.118), true)          # patch on the back
	_mesh(torso, _cyl(0.13, 0.15, 0.07), JACKET_DK, Vector3(0, 0.53, 0))               # collar
	_mesh(torso, _sphere(0.13, 0.16), JACKET_DK, Vector3(0, 0.49, 0.13))               # hood bunched at the back
	var ring := TorusMesh.new()
	ring.inner_radius = 0.1
	ring.outer_radius = 0.125
	ring.rings = 16
	ring.ring_segments = 6
	_mesh(torso, ring, PHONES, Vector3(0, 0.59, 0.01))
	for s in [-1.0, 1.0]:
		var cup := _mesh(torso, _cyl(0.05, 0.05, 0.04), PHONES, Vector3(0.12 * s, 0.6, -0.02))
		cup.rotation.z = PI * 0.5
	head = _pivot(torso, Vector3(0, 0.56, 0))
	_mesh(head, _cyl(0.05, 0.055, 0.12), SKIN, Vector3(0, 0.02, 0))
	_mesh(head, _sphere(0.15, 0.36), SKIN, Vector3(0, 0.17, 0))
	_mesh(head, _sphere(0.163, 0.33), HAIR, Vector3(0, 0.215, 0.025))
	for s in [-1.0, 1.0]:
		_mesh(head, _box(0.04, 0.055, 0.02), EYE, Vector3(0.055 * s, 0.16, -0.14), true, false)
		_mesh(head, _box(0.06, 0.012, 0.02), HAIR, Vector3(0.058 * s, 0.205, -0.143), true, false)
	# hair: [x, y, z, tilt about x, tilt about z, length, radius]; strands fall down and back, bangs sweep to one side
	var strands := [[0.0, 0.33, 0.02, 0.5, 0.0, 0.16, 0.06], [0.07, 0.32, 0.04, 0.7, -0.5, 0.14, 0.055], [-0.07, 0.32, 0.04, 0.7, 0.5, 0.14, 0.055],
		[0.0, 0.2, 0.15, 2.1, 0.0, 0.22, 0.07], [0.08, 0.2, 0.13, 2.2, -0.4, 0.2, 0.06], [-0.08, 0.2, 0.13, 2.2, 0.4, 0.2, 0.06],
		[0.15, 0.17, 0.0, 2.8, -0.35, 0.2, 0.05], [-0.15, 0.17, 0.0, 2.8, 0.35, 0.2, 0.05],
		[-0.06, 0.27, -0.12, -2.5, 0.5, 0.17, 0.05], [0.02, 0.28, -0.13, -2.6, 0.25, 0.17, 0.05], [0.09, 0.26, -0.11, -2.7, -0.2, 0.14, 0.045],
		[0.0, 0.15, 0.2, 2.5, 0.0, 0.32, 0.06]]
	for st in strands:
		var m := _mesh(head, _cyl(0.0, st[6], st[5]), HAIR if st[5] < 0.3 else HAIR_LT, Vector3(st[0], st[1], st[2]))
		m.rotation = Vector3(st[3], 0.0, st[4])
	_mesh(head, _sphere(0.045), PHONES, Vector3(0, 0.17, 0.2))                         # hair tie
	for s in [-1.0, 1.0]:
		var th := _pivot(hips, Vector3(0.1 * s, 0, 0))
		_mesh(th, _capsule(0.08, 0.48), PANTS, Vector3(0, -0.22, 0))
		_mesh(th, _box(0.05, 0.12, 0.1), PANTS, Vector3(0.08 * s, -0.25, 0), true)        # cargo pocket
		var sh := _pivot(th, Vector3(0, -0.45, 0))
		_mesh(sh, _capsule(0.07, 0.44), PANTS, Vector3(0, -0.2, 0))
		_mesh(sh, _box(0.12, 0.09, 0.24), SHOE, Vector3(0, -0.41, -0.04), true)
		_mesh(sh, _box(0.13, 0.03, 0.25), SOLE, Vector3(0, -0.465, -0.04), true)
		thigh.append(th)
		shin.append(sh)
		var ua := _pivot(torso, Vector3(0.24 * s, 0.47, 0))
		_mesh(ua, _capsule(0.065, 0.32), JACKET, Vector3(0, -0.14, 0))
		var fa := _pivot(ua, Vector3(0, -0.28, 0))
		_mesh(fa, _capsule(0.058, 0.28), JACKET, Vector3(0, -0.12, 0))
		_mesh(fa, _cyl(0.062, 0.062, 0.05), TRIM, Vector3(0, -0.22, 0))
		_mesh(fa, _sphere(0.05), SKIN, Vector3(0, -0.28, 0))
		uarm.append(ua)
		farm.append(fa)

func _pivot(parent: Node3D, at: Vector3) -> Node3D:
	var n := Node3D.new()
	n.position = at
	parent.add_child(n)
	return n

func _mesh(parent: Node3D, mesh: Mesh, col: Color, at: Vector3, box := false, outline := true) -> MeshInstance3D:
	var m := MeshInstance3D.new()
	m.mesh = mesh
	m.material_override = Toon.mat(col, box, {"outline": outline, "width": 1.6, "rim": 0.6})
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
	s.radial_segments = 18
	s.rings = 9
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
	c.radial_segments = 10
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

