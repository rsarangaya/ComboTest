extends Node3D
# The player character, an original design built from smooth cel-shaded shapes (tubes from meshgen.gd, no boxes): messy dark-brown hair with a short ponytail, a teal bomber
# jacket with mustard trim over a white shirt, red headphones round the neck, charcoal cargo pants and white sneakers with red soles.
# Poses are blended procedurally from the movement state.

const Toon := preload("res://scripts/toon.gd")
const P := preload("res://scripts/player.gd")
const MG := preload("res://scripts/meshgen.gd")

const SKIN := Color("f4dccb")
const HAIR := Color("1f2336")
const HAIR_LT := Color("2b3150")
const JACKET := Color("2c8c80")
const JACKET_DK := Color("1f6b62")
const TRIM := Color("f0bb45")
const SHIRT := Color("f5f2ea")
const PANTS := Color("2e3039")
const SHOE := Color("f4f3ee")
const SOLE := Color("d8413a")
const PHONES := Color("e2463d")
const EYE := Color("c08a2c")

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
const HC := Vector3(0, 0.19, 0)
const HEAD_FLIP := false                   # centre of the head, in the head pivot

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
	var skin_opts := {"shadow_tint": Vector3(0.9, 0.72, 0.75), "rim": 0.35, "soft_shade": 0.55}
	var face_opts := skin_opts.duplicate()
	face_opts.merge({"face": true, "iris_color": EYE, "brow_color": HAIR})
	_mesh(head, _head_cage(), SKIN, HC, face_opts)
	_mesh(head, MG.tube(PackedVector3Array([Vector3(0, 0.19, -0.143), Vector3(0, 0.155, -0.156), Vector3(0, 0.143, -0.152)]),
		[Vector2(0.009, 0.006), Vector2(0.013, 0.011), Vector2(0.01, 0.007)], 8), SKIN, Vector3.ZERO, skin_opts)       # nose
	for s in [-1.0, 1.0]:
		var ear := _mesh(head, _sphere(0.032), SKIN, Vector3(0.118 * s, 0.16, 0.02), skin_opts)
		ear.scale = Vector3(0.45, 0.95, 0.7)
	var hair_opts := {"spec": 0.8, "spec_size": 0.93, "rim": 0.9, "shadow_tint": Vector3(0.55, 0.55, 0.8)}
	var cap := _mesh(head, _sphere(0.143), HAIR, HC + Vector3(0, 0.028, 0.012), hair_opts)
	cap.scale = Vector3(0.95, 1.05, 1.02)
	_mesh(head, _hair_mesh(), HAIR, Vector3.ZERO, hair_opts)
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

# the head: an upright oval, narrowed below the cheekbones into a V-shaped jaw and a pointed chin
# The head as a modelled cage, subdivided: rings from the crown down to the chin, each a rounded square (squarer at the face, rounder
# at the back): [height above the head centre, half width, front depth, back depth]. Wide cranium, cheekbones at the eyes, a jaw corner,
# a narrow pointed chin. Built around the head centre so the face shader can find the features.
func _head_cage() -> ArrayMesh:
	var rings := [[0.16, 0.05, 0.045, 0.06], [0.135, 0.1, 0.09, 0.115], [0.095, 0.128, 0.125, 0.145], [0.045, 0.136, 0.14, 0.155],
		[0.0, 0.133, 0.146, 0.15], [-0.04, 0.127, 0.148, 0.138], [-0.08, 0.114, 0.145, 0.118], [-0.115, 0.092, 0.138, 0.09],
		[-0.145, 0.062, 0.128, 0.06], [-0.168, 0.032, 0.115, 0.034]]
	var S := 12
	var pts := PackedVector3Array()
	for r in rings:
		for i in S:
			var th := TAU * float(i) / float(S)
			var sn := sin(th)
			var cs := cos(th)
			var pf := 2.6 if cs > 0.0 else 2.0
			var x: float = r[1] * 0.92 * signf(sn) * pow(absf(sn), 2.0 / pf)
			var z: float = -(r[2] if cs > 0.0 else r[3]) * signf(cs) * pow(absf(cs), 2.0 / pf)
			pts.append(Vector3(x, r[0], z))
	var top := pts.size()
	pts.append(Vector3(0, 0.17, 0.008))
	var bot := pts.size()
	pts.append(Vector3(0, -0.15, 0.0))
	var faces: Array = []
	for j in rings.size() - 1:
		for i in S:
			var i2 := (i + 1) % S
			faces.append([j * S + i, (j + 1) * S + i, (j + 1) * S + i2, j * S + i2])
	var last := (rings.size() - 1) * S
	for i in S:
		var i2 := (i + 1) % S
		faces.append([top, i, i2])
		faces.append([bot, last + i2, last + i])
	var sub := MG.subdivide(pts, faces, 2)
	return MG.poly_mesh(sub[0], sub[1], HEAD_FLIP)

func _head_mesh(rad: float) -> ArrayMesh:
	var a := _sphere(rad).get_mesh_arrays()
	var vs: PackedVector3Array = a[Mesh.ARRAY_VERTEX]
	var ns: PackedVector3Array = a[Mesh.ARRAY_NORMAL]
	for i in vs.size():
		var p := vs[i]
		var low := clampf(-p.y / rad, 0.0, 1.0)            # 0 at the middle, 1 at the chin
		var k := 0.9 * (1.0 - 0.58 * pow(low, 1.15))
		p.x *= k
		p.z *= 1.0 - 0.18 * low * low
		if p.z < 0.0:
			p.z -= 0.022 * low * (1.0 - clampf(absf(p.x) / (rad * 0.5), 0.0, 1.0))      # the chin comes forward
		p.y *= 1.08 + 0.2 * low
		vs[i] = p
		var n := ns[i]
		ns[i] = Vector3(n.x / k, n.y + 0.3 * low * (1.0 - absf(n.y)), n.z).normalized()
	a[Mesh.ARRAY_VERTEX] = vs
	a[Mesh.ARRAY_NORMAL] = ns
	a[Mesh.ARRAY_TANGENT] = null
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a)
	return m

# short, messy, layered hair like the reference: a heavy fringe falling to the eyes in points, side locks over the ears, a back that
# flares out in spikes, a ruffled crown and two antenna strands. All the locks are merged into one mesh (one draw, one outline).
func _hair_mesh() -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var r := RandomNumberGenerator.new()
	r.seed = 11
	# [azimuth from the front (deg), elevation (deg), flow, length, width, droop]
	var L: Array = []
	var bang_th := [-50.0, -34.0, -19.0, -5.0, 9.0, 23.0, 37.0, 52.0]
	var bang_len := [0.18, 0.12, 0.15, 0.21, 0.11, 0.16, 0.13, 0.17]      # short over the eyes, one long point between them
	for i in bang_th.size():
		var t: float = bang_th[i]
		L.append([t, 52.0 + r.randf_range(-3, 3), Vector3(sin(deg_to_rad(t)) * 0.3 + r.randf_range(-0.12, 0.12), -1.0, -0.55), bang_len[i], 0.046 + r.randf_range(-0.006, 0.008), r.randf_range(0.35, 0.7)])
	for sd in [-1.0, 1.0]:
		L.append([76.0 * sd, 30.0, Vector3(0.05 * sd, -1.0, -0.12), 0.21, 0.046, 0.6])
		L.append([100.0 * sd, 26.0, Vector3(0.05 * sd, -1.0, 0.08), 0.2, 0.046, 0.6])
		L.append([122.0 * sd, 30.0, Vector3(0.15 * sd, -0.95, 0.3), 0.18, 0.05, 0.55])
	for t2 in [140.0, 160.0, 180.0, 200.0, 220.0]:
		var tr := deg_to_rad(t2)
		L.append([t2, 34.0 + r.randf_range(-6, 6), Vector3(sin(tr) * 0.25, -0.85, -cos(tr) * 0.3), 0.19 + r.randf_range(-0.02, 0.03), 0.056, 0.5])
	for t3 in [150.0, 180.0, 210.0]:
		var tr3 := deg_to_rad(t3)
		L.append([t3, 6.0, Vector3(sin(tr3) * 0.4, -1.0, -cos(tr3) * 0.4), 0.15, 0.05, 0.3])
	for t4 in [-75.0, -35.0, 0.0, 35.0, 75.0, 115.0, 150.0, 180.0, 210.0, 245.0]:      # a ruffled, spiky crown
		var tr4 := deg_to_rad(t4)
		L.append([t4, 62.0 + r.randf_range(-6, 8), Vector3(sin(tr4) * 0.5, 0.15, 0.75 - cos(tr4) * 0.3), 0.14 + r.randf_range(0.0, 0.05), 0.05, 0.7])
	for l in L:
		var th := deg_to_rad(l[0])
		var ph := deg_to_rad(l[1])
		var nrm := Vector3(sin(th) * cos(ph), sin(ph), -cos(th) * cos(ph))
		var start := HC + Vector3(nrm.x * 0.122, nrm.y * 0.155 + 0.022, nrm.z * 0.138)          # roots just under the cap
		var flow: Vector3 = l[2]
		var dir := (nrm * 0.12 + flow.normalized()).normalized()
		st.append_from(MG.lock(start, dir, l[3], l[4], l[5]), 0, Transform3D.IDENTITY)
	# antenna strands on top
	for k in 2:
		var sx := 0.012 if k == 0 else -0.02
		var path := PackedVector3Array([HC + Vector3(sx, 0.17, 0.02), HC + Vector3(sx + 0.005, 0.235, 0.04), HC + Vector3(sx + 0.02, 0.27, 0.0), HC + Vector3(sx + 0.035, 0.26, -0.05 + k * 0.02)])
		st.append_from(MG.tube(path, [Vector2(0.012, 0.008), Vector2(0.01, 0.007), Vector2(0.007, 0.005), Vector2(0.002, 0.002)], 6, Vector3(1, 0, 0), true, false), 0, Transform3D.IDENTITY)
	return st.commit()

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

