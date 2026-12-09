extends Node3D
# The player character, built from simple cel-shaded shapes: spiky silver-blue hair, a dark coat with gold trim and long tails,
# and a red scarf simulated as a rope so it streams behind you. Poses are blended procedurally from the movement state.

const Toon := preload("res://scripts/toon.gd")
const P := preload("res://scripts/player.gd")

const SKIN := Color("f4d6c3")
const HAIR := Color("c7d3ee")
const HAIR_DK := Color("8f9cc6")
const COAT := Color("262842")
const COAT_LT := Color("3a3d63")
const GOLD := Color("e0ad4a")
const PANTS := Color("2b2a3a")
const BOOT := Color("5b3a2c")
const SCARF := Color("d23a45")
const EYE := Color("2a4f9a")

var player
var hips: Node3D
var torso: Node3D
var head: Node3D
var thigh: Array[Node3D] = []
var shin: Array[Node3D] = []
var uarm: Array[Node3D] = []
var farm: Array[Node3D] = []
var tail: Array[Node3D] = []
var scarf_p: Array[Vector3] = []
var scarf_o: Array[Vector3] = []
var scarf_m: Array[MeshInstance3D] = []
const SEG := 0.14
const NSEG := 7
var phase := 0.0
var face := 0.0
var t := 0.0
var started := false

func _ready() -> void:
	top_level = true
	hips = _pivot(self, Vector3(0, 0.95, 0))
	torso = _pivot(hips, Vector3(0, 0.02, 0))
	_mesh(torso, _box(0.36, 0.5, 0.22), COAT, Vector3(0, 0.27, 0), true)
	_mesh(torso, _box(0.38, 0.07, 0.24), GOLD, Vector3(0, 0.05, 0), true)
	_mesh(torso, _box(0.06, 0.4, 0.02), GOLD, Vector3(0.05, 0.3, -0.115), true)
	_mesh(torso, _box(0.44, 0.08, 0.26), COAT_LT, Vector3(0, 0.5, 0), true)
	for s in [-1.0, 1.0]:
		_mesh(torso, _sphere(0.085), GOLD, Vector3(0.22 * s, 0.5, 0))
	head = _pivot(torso, Vector3(0, 0.56, 0))
	_mesh(head, _cyl(0.05, 0.055, 0.12), SKIN, Vector3(0, 0.02, 0))
	_mesh(head, _sphere(0.15, 0.36), SKIN, Vector3(0, 0.17, 0))
	_mesh(head, _sphere(0.165, 0.34), HAIR, Vector3(0, 0.215, 0.03))
	for s in [-1.0, 1.0]:
		_mesh(head, _box(0.04, 0.06, 0.02), EYE, Vector3(0.055 * s, 0.16, -0.14), true, false)
	# spikes: swept back and out, a few falling over the forehead
	var spikes := [[0.0, 0.33, 0.1, -0.9, 0.0, 0.26], [0.1, 0.3, 0.14, -1.2, -0.5, 0.24], [-0.1, 0.3, 0.14, -1.2, 0.5, 0.24],
		[0.13, 0.22, 0.12, -1.5, -1.0, 0.22], [-0.13, 0.22, 0.12, -1.5, 1.0, 0.22], [0.0, 0.2, 0.18, -2.0, 0.0, 0.26],
		[0.07, 0.15, 0.17, -2.3, -0.6, 0.2], [-0.07, 0.15, 0.17, -2.3, 0.6, 0.2],
		[0.06, 0.27, -0.12, 2.6, -0.3, 0.16], [-0.05, 0.27, -0.13, 2.7, 0.35, 0.15], [0.12, 0.22, -0.08, 2.4, -0.9, 0.14]]
	for sp in spikes:
		var m := _mesh(head, _cyl(0.0, 0.07, sp[5]), HAIR if sp[2] > 0.0 else HAIR_DK, Vector3(sp[0], sp[1], sp[2]))
		m.rotation = Vector3(-sp[3], 0.0, sp[4])
	for s in [-1.0, 1.0]:
		var th := _pivot(hips, Vector3(0.1 * s, 0, 0))
		_mesh(th, _capsule(0.075, 0.48), PANTS, Vector3(0, -0.22, 0))
		var sh := _pivot(th, Vector3(0, -0.45, 0))
		_mesh(sh, _capsule(0.07, 0.46), BOOT, Vector3(0, -0.21, 0))
		_mesh(sh, _box(0.11, 0.07, 0.22), BOOT, Vector3(0, -0.43, -0.04), true)
		thigh.append(th)
		shin.append(sh)
		var ua := _pivot(torso, Vector3(0.24 * s, 0.47, 0))
		_mesh(ua, _capsule(0.06, 0.32), COAT, Vector3(0, -0.14, 0))
		var fa := _pivot(ua, Vector3(0, -0.28, 0))
		_mesh(fa, _capsule(0.052, 0.28), COAT, Vector3(0, -0.12, 0))
		_mesh(fa, _box(0.12, 0.04, 0.12), GOLD, Vector3(0, -0.2, 0), true)
		_mesh(fa, _sphere(0.05), SKIN, Vector3(0, -0.28, 0))
		uarm.append(ua)
		farm.append(fa)
		var tl := _pivot(hips, Vector3(0.1 * s, 0.02, 0.1))
		_mesh(tl, _box(0.17, 0.6, 0.03), COAT, Vector3(0, -0.3, 0), true)
		_mesh(tl, _box(0.17, 0.05, 0.035), GOLD, Vector3(0, -0.58, 0), true)
		tail.append(tl)
	for i in NSEG + 1:
		scarf_p.append(Vector3.ZERO)
		scarf_o.append(Vector3.ZERO)
	for i in NSEG:
		var m := MeshInstance3D.new()
		m.mesh = _box(0.12 - i * 0.008, 0.025, SEG + 0.02)
		m.material_override = Toon.mat(SCARF, true)
		m.top_level = true
		add_child(m)
		scarf_m.append(m)
	_mesh(torso, _cyl(0.1, 0.12, 0.09), SCARF, Vector3(0, 0.57, 0))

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
	var tails := -0.1 - minf(hs * 0.07, 1.2)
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
			tails = -1.25
		P.AIR:
			var up := clampf(v.y / 6.0, -1.0, 1.0)
			th = [0.75 - up * 0.2, -0.15]
			sh = [-1.3, -0.6 - maxf(up, 0.0) * 0.5]
			ua = [0.4 + up * 0.5, -0.3 + up * 0.4]
			uz = [-0.55, 0.55]
			fa = [0.6, 0.6]
			lean = -0.12
			tails = -0.6 - maxf(-v.y, 0.0) * 0.08
		P.CLIMB:
			phase += dt * 11.0
			var s2 := sin(phase)
			ua = [2.7 + s2 * 0.45, 2.7 - s2 * 0.45]
			fa = [0.5, 0.5]
			th = [0.9 + s2 * 0.5, 0.9 - s2 * 0.5]
			sh = [-1.2, -1.2]
			lean = -0.05
			hd = 0.25
			tails = -0.2
	tails += sin(t * 9.0 + hs) * 0.04 * minf(hs / 6.0, 1.0)
	hips.position.y = lerpf(hips.position.y, 0.95 + hy, k)
	_rot(torso, lean, 0.0, k)
	_rot(head, hd, 0.0, k)
	for i in 2:
		_rot(thigh[i], th[i], 0.0, k)
		_rot(shin[i], sh[i], 0.0, k)
		_rot(uarm[i], ua[i], uz[i], k)
		_rot(farm[i], fa[i], 0.0, k)
		_rot(tail[i], tails, 0.0, k)
	_scarf(dt, v)

# the scarf: a rope of points from the back of the neck, pushed back by the air you move through
func _scarf(dt: float, v: Vector3) -> void:
	var anchor := torso.global_transform * Vector3(0, 0.55, 0.1)
	if scarf_p[0].distance_to(anchor) > 3.0:
		for i in scarf_p.size():
			scarf_p[i] = anchor + Vector3(0, -SEG * i, 0)
			scarf_o[i] = scarf_p[i]
	scarf_p[0] = anchor
	var wind := -v * 0.6 + Vector3(sin(t * 1.7) * 0.6, 0.0, cos(t * 1.3) * 0.6)
	var dt2 := minf(dt, 0.033)
	for i in range(1, scarf_p.size()):
		var cur := scarf_p[i]
		var vel := (cur - scarf_o[i]) * 0.9
		scarf_o[i] = cur
		scarf_p[i] = cur + vel + (Vector3.DOWN * 9.0 + wind * 1.4) * dt2 * dt2
	for _it in 3:
		for i in range(1, scarf_p.size()):
			var a := scarf_p[i - 1]
			var d := scarf_p[i] - a
			var l := d.length()
			if l > 0.0001:
				scarf_p[i] = a + d / l * SEG
	for i in NSEG:
		var a := scarf_p[i]
		var b := scarf_p[i + 1]
		var mid := (a + b) * 0.5
		var dir := b - a
		if dir.length() < 0.001:
			continue
		var up := Vector3.UP if absf(dir.normalized().y) < 0.95 else Vector3.FORWARD
		scarf_m[i].global_transform = Transform3D(Basis.looking_at(dir, up), mid)
