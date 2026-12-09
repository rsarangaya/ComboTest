extends Node3D
# A VRoid character (.glb from tools/blender) brought to life procedurally: cel-shaded materials with outlines, blinking, and poses
# blended per bone from whatever drives it (the player, or an NPC). The driver exposes: velocity, st (the player's movement states),
# crouch_amt, inp, yaw, m_from/m_to (mantle), wall_n (climb), impact, and vis_pos().
#
# Angles follow the old rig: x swings forward (+) and back, z spreads outward (+, mirrored per side), y twists. They are applied about
# the model's own axes in a "reference" pose (the T-pose with the arms brought down), so an elbow bends forward whatever the bone's
# own orientation in the file.

const Toon := preload("res://scripts/toon.gd")
const P := preload("res://scripts/player.gd")
const TOON_CUT := preload("res://shaders/toon_cutout.gdshader")
const TOON_BLEND := preload("res://shaders/toon_blend.gdshader")

const ARM_DOWN := 1.35            # radians from the file's T-pose down to hanging arms

const BONES := {
	"hips": "J_Bip_C_Hips", "spine": "J_Bip_C_Spine", "chest": "J_Bip_C_Chest", "upper": "J_Bip_C_UpperChest", "neck": "J_Bip_C_Neck",
	"head": "J_Bip_C_Head", "shoulder.L": "J_Bip_L_Shoulder", "shoulder.R": "J_Bip_R_Shoulder",
	"upperarm.L": "J_Bip_L_UpperArm", "upperarm.R": "J_Bip_R_UpperArm", "forearm.L": "J_Bip_L_LowerArm", "forearm.R": "J_Bip_R_LowerArm",
	"hand.L": "J_Bip_L_Hand", "hand.R": "J_Bip_R_Hand", "thigh.L": "J_Bip_L_UpperLeg", "thigh.R": "J_Bip_R_UpperLeg",
	"shin.L": "J_Bip_L_LowerLeg", "shin.R": "J_Bip_R_LowerLeg", "foot.L": "J_Bip_L_Foot", "foot.R": "J_Bip_R_Foot",
}

# key poses, also previewed in Blender (tools/blender/make_characters.py): bone -> Vector3(x, z, y); "_drop" lowers the hips
const POSES := {
	"slide": {"hips": Vector3(0.5, 0, 0.25), "spine": Vector3(0.15, 0, 0), "chest": Vector3(0, 0, -0.2), "head": Vector3(-0.55, 0, -0.1),
		"thigh.R": Vector3(1.15, 0.05, 0), "shin.R": Vector3(-0.1, 0, 0), "thigh.L": Vector3(0.55, -0.35, 0), "shin.L": Vector3(-2.0, 0, 0),
		"upperarm.L": Vector3(-0.4, 0.75, 0), "forearm.L": Vector3(0.2, 0, 0), "upperarm.R": Vector3(0.9, 0.3, 0), "forearm.R": Vector3(0.6, 0, 0), "_drop": 0.55},
	"jump": {"spine": Vector3(-0.1, 0, 0), "head": Vector3(0.1, 0, 0), "thigh.R": Vector3(1.3, 0, 0), "shin.R": Vector3(-1.9, 0, 0),
		"thigh.L": Vector3(0.25, 0, 0), "shin.L": Vector3(-0.7, 0, 0), "upperarm.R": Vector3(-0.4, 0.5, 0), "forearm.R": Vector3(0.6, 0, 0),
		"upperarm.L": Vector3(1.6, 0.3, 0), "forearm.L": Vector3(0.5, 0, 0)},
	"fall": {"spine": Vector3(0.1, 0, 0), "thigh.R": Vector3(0.5, 0.1, 0), "shin.R": Vector3(-0.8, 0, 0), "thigh.L": Vector3(0.05, -0.1, 0),
		"shin.L": Vector3(-0.4, 0, 0), "upperarm.R": Vector3(0.3, 1.1, 0), "forearm.R": Vector3(0.6, 0, 0), "upperarm.L": Vector3(0.3, 1.1, 0), "forearm.L": Vector3(0.6, 0, 0)},
	"mantle": {"hips": Vector3(-0.35, 0, 0), "spine": Vector3(-0.2, 0, 0), "head": Vector3(0.45, 0, 0), "upperarm.R": Vector3(0.55, 0.15, 0),
		"forearm.R": Vector3(-0.15, 0, 0), "upperarm.L": Vector3(0.55, 0.15, 0), "forearm.L": Vector3(-0.15, 0, 0), "thigh.R": Vector3(1.9, 0.15, 0),
		"shin.R": Vector3(-2.2, 0, 0), "foot.R": Vector3(0.4, 0, 0), "thigh.L": Vector3(0.2, -0.05, 0), "shin.L": Vector3(-0.5, 0, 0), "_drop": 0.05},
}

var driver                         # player.gd or npc.gd
var gait := "normal"               # normal / elderly / child / jog
var skel: Skeleton3D
var face_mi: MeshInstance3D
var blink_idx := -1
var idx := {}                      # key -> bone index
var ref_local := {}                # bone index -> Quaternion: rest with the arms down
var ref_inv := {}                  # bone index -> Basis: inverse of the reference global orientation
var hips_rest := Vector3.ZERO
var cur := {}                      # key -> Vector3 current angles (smoothed)
var hips_y := 0.0
var face := 0.0
var started := false
var phase := 0.0
var t := 0.0
var blink_t := 2.0
var land := 0.0
var speed_ref := 8.8
var turn_rate := 0.0

func setup(scene: PackedScene, height_scale := 1.0) -> void:
	top_level = true
	var model := scene.instantiate()
	add_child(model)
	model.scale = Vector3.ONE * height_scale
	skel = _find(model, "Skeleton3D") as Skeleton3D
	for k in BONES:
		var i := skel.find_bone(BONES[k])
		if i >= 0:
			idx[k] = i
	# reference pose: rest, with the upper arms turned down from the T-pose
	var ref_glob := {}
	for i in skel.get_bone_count():
		var q := skel.get_bone_rest(i).basis.get_rotation_quaternion()
		var par := skel.get_bone_parent(i)
		var pg: Basis = ref_glob[par] if par >= 0 else Basis()
		var g_rest := pg * Basis(q)
		for side in ["L", "R"]:
			if idx.get("upperarm." + side, -2) == i:
				var s := -1.0 if side == "L" else 1.0
				var ax := (g_rest.inverse() * Vector3(0, 0, 1)).normalized()
				q = q * Quaternion(ax, -ARM_DOWN * s)
		ref_local[i] = q
		ref_glob[i] = pg * Basis(q)
		ref_inv[i] = (ref_glob[i] as Basis).inverse()
	if idx.has("hips"):
		hips_rest = skel.get_bone_rest(idx["hips"]).origin
	for i in ref_local:                              # bones the animation does not drive sit in the reference pose
		skel.set_bone_pose_rotation(i, ref_local[i])
	_materials(model)

func _find(n: Node, cls: String) -> Node:
	if n.get_class() == cls:
		return n
	for c in n.get_children():
		var r := _find(c, cls)
		if r:
			return r
	return null

# cel shading for every surface: the model's own texture, cut-out or see-through where the file says so, an outline on the main shapes
func _materials(root: Node) -> void:
	var stack: Array = [root]
	while stack.size() > 0:
		var n: Node = stack.pop_back()
		for c in n.get_children():
			stack.append(c)
		if not (n is MeshInstance3D):
			continue
		var mi := n as MeshInstance3D
		var is_face := mi.name.begins_with("Face")
		if is_face:
			face_mi = mi
			blink_idx = mi.find_blend_shape_by_name("blink")
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		for s in mi.mesh.get_surface_count():
			var src = mi.mesh.surface_get_material(s)
			var tex: Texture2D = null
			var col := Color.WHITE
			var mode := 0
			var name := ""
			if src is StandardMaterial3D:
				tex = src.albedo_texture
				col = src.albedo_color
				mode = src.transparency
				name = src.resource_name
			var m := ShaderMaterial.new()
			var see_through := mode == BaseMaterial3D.TRANSPARENCY_ALPHA or mode == BaseMaterial3D.TRANSPARENCY_ALPHA_DEPTH_PRE_PASS
			m.shader = TOON_BLEND if see_through else (TOON_CUT if mode != 0 else Toon.TOON)
			m.set_shader_parameter("albedo", col)
			m.set_shader_parameter("use_tex", tex != null)
			if tex:
				m.set_shader_parameter("albedo_tex", tex)
			var skin := name.contains("SKIN")
			var eye := name.contains("EYE") or name.contains("FACE")
			if eye or (is_face and skin):
				m.set_shader_parameter("shadow_tint", Vector3(0.93, 0.86, 0.88))      # anime faces stay clean: barely any shadow
				m.set_shader_parameter("rim", 0.0)
			elif skin:
				m.set_shader_parameter("shadow_tint", Vector3(0.86, 0.72, 0.76))
				m.set_shader_parameter("rim", 0.3)
			else:
				m.set_shader_parameter("rim", 0.4)
			if not see_through and not eye:
				var o := ShaderMaterial.new()
				o.shader = Toon.OUTLINE
				o.set_shader_parameter("width_px", 1.4)
				m.next_pass = o
			mi.set_surface_override_material(s, m)

func _process(dt: float) -> void:
	if skel == null or driver == null:
		return
	t += dt
	global_position = driver.vis_pos()
	var v: Vector3 = driver.velocity
	var hs := Vector2(v.x, v.z).length()
	var stn: int = driver.st
	if not started:
		started = true
		face = driver.yaw
	# facing
	var want := face
	if stn == P.MANTLE:
		var d: Vector3 = driver.m_to - driver.m_from
		if Vector2(d.x, d.z).length() > 0.05:
			want = atan2(-d.x, -d.z)
	elif stn == P.CLIMB:
		var wn: Vector3 = driver.wall_n
		want = atan2(wn.x, wn.z)
	elif hs > 0.5:
		want = atan2(-v.x, -v.z)
	var f0 := face
	face = lerp_angle(face, want, 1.0 - exp(-dt * 12.0))
	turn_rate = lerpf(turn_rate, angle_difference(f0, face) / maxf(dt, 0.001), 1.0 - exp(-dt * 8.0))
	var turn := clampf(turn_rate * 0.06, -0.18, 0.18)          # lean into the turn by how fast we turn, a little
	rotation = Vector3(0, face, 0)
	# landing squash
	var lc = driver.get("land_clock")
	if lc != null and float(lc) < dt * 1.5 and float(driver.get("land_speed")) > 2.5:
		land = minf(1.0, float(driver.get("land_speed")) / 12.0)
	land = maxf(land - dt * 4.0, 0.0)
	# blink every few seconds
	blink_t -= dt
	if blink_idx >= 0 and face_mi:
		var b := 0.0
		if blink_t < 0.12:
			b = sin(clampf(blink_t / 0.12, 0.0, 1.0) * PI)
		if blink_t <= 0.0:
			blink_t = randf_range(2.0, 5.0)
		face_mi.set_blend_shape_value(blink_idx, b)
	var pose := _pose(dt, stn, v, hs, turn)
	var k := 1.0 - exp(-dt * 15.0)
	for key in idx:
		var tgt: Vector3 = pose.get(key, Vector3.ZERO)
		cur[key] = (cur.get(key, Vector3.ZERO) as Vector3).lerp(tgt, k)
	hips_y = lerpf(hips_y, pose.get("_y", 0.0), k)
	_apply()

# target angles for this frame
func _pose(dt: float, stn: int, v: Vector3, hs: float, turn: float) -> Dictionary:
	var o := {}
	var crouch: float = driver.crouch_amt
	match stn:
		P.GROUND:
			var cadence := 1.0
			var stride := 1.0
			var hunch := 0.0
			match gait:
				"elderly":
					cadence = 0.8
					stride = 0.6
					hunch = 0.3
				"child":
					cadence = 1.35
					stride = 0.85
				"jog":
					cadence = 1.05
			var amp := clampf(hs / speed_ref, 0.0, 1.25)
			phase += dt * (hs / maxf(0.55 + hs * 0.11, 0.3)) * 1.6 * cadence
			var s := sin(phase)
			var c := cos(phase)
			var moving := clampf(hs / 0.8, 0.0, 1.0)
			var sw := (0.28 + 0.72 * amp) * moving * stride
			for side in ["L", "R"]:
				var sg := 1.0 if side == "L" else -1.0
				var ph := s * sg
				var fwd := c * sg                                          # > 0 while this leg swings forward
				o["thigh." + side] = Vector3(ph * 0.9 * sw + 0.05 * amp + crouch * 0.95, 0, 0)
				o["shin." + side] = Vector3(-(0.12 + maxf(0.0, fwd) * (0.55 + 1.15 * amp)) * moving - crouch * 1.7, 0, 0)
				o["foot." + side] = Vector3((maxf(0.0, -fwd) * 0.45 * amp - minf(ph, 0.0) * 0.2) * moving + crouch * 0.6, 0, 0)
				o["upperarm." + side] = Vector3(-ph * (0.35 + 0.75 * amp) * moving * stride, 0.1 + 0.06 * amp + 0.06 * (1.0 - moving), 0)
				o["forearm." + side] = Vector3(0.25 + (0.3 + 1.15 * amp) * moving, 0, 0)
				o["hand." + side] = Vector3(0.15, 0.05, 0)
			var lean := -(0.04 + 0.2 * amp) * moving - crouch * 0.35 - hunch
			o["hips"] = Vector3(0, c * 0.03 * moving, s * 0.13 * amp)        # sway and twist with the stride
			o["spine"] = Vector3(lean * 0.5, 0, 0)
			o["chest"] = Vector3(lean * 0.5 + sin(t * 2.1) * 0.012 * (1.0 - moving), -turn * moving, -s * 0.22 * amp)   # shoulders counter the hips; lean into turns
			o["neck"] = Vector3(-lean * 0.35 + hunch * 0.5, 0, s * 0.06 * amp)
			o["head"] = Vector3(-lean * 0.25 + hunch * 0.3, 0, s * 0.05 * amp)
			o["_y"] = -absf(c) * 0.045 * amp * moving - 0.015 * amp - crouch * 0.36 - land * 0.12
		P.SLIDE:
			o = _from(POSES["slide"])
		P.AIR:
			var up := clampf(v.y / 6.0, -1.0, 1.0)
			var a := _from(POSES["jump"])
			var b := _from(POSES["fall"])
			o = _blend(b, a, clampf(up * 0.5 + 0.5, 0.0, 1.0))
		P.CLIMB:
			phase += dt * 9.0
			var s2 := sin(phase)
			o["upperarm.L"] = Vector3(2.6 + s2 * 0.45, 0.12, 0)
			o["upperarm.R"] = Vector3(2.6 - s2 * 0.45, 0.12, 0)
			o["forearm.L"] = Vector3(0.6 - s2 * 0.3, 0, 0)
			o["forearm.R"] = Vector3(0.6 + s2 * 0.3, 0, 0)
			o["thigh.L"] = Vector3(0.9 + s2 * 0.55, 0, 0)
			o["thigh.R"] = Vector3(0.9 - s2 * 0.55, 0, 0)
			o["shin.L"] = Vector3(-1.2 - s2 * 0.3, 0, 0)
			o["shin.R"] = Vector3(-1.2 + s2 * 0.3, 0, 0)
			o["head"] = Vector3(-0.3, 0, 0)
		P.MANTLE:
			o = _from(POSES["mantle"])
	return o

func _from(p: Dictionary) -> Dictionary:
	var o := {}
	for key in p:
		if key == "_drop":
			o["_y"] = -float(p[key])
		else:
			o[key] = p[key]
	return o

func _blend(a: Dictionary, b: Dictionary, w: float) -> Dictionary:
	var o := {}
	for key in a:
		o[key] = a[key]
	for key in b:
		if key == "_y":
			o[key] = lerpf(float(a.get(key, 0.0)), float(b[key]), w)
		else:
			o[key] = (a.get(key, Vector3.ZERO) as Vector3).lerp(b[key], w)
	for key in a:
		if not b.has(key) and key != "_y":
			o[key] = (a[key] as Vector3).lerp(Vector3.ZERO, w)
	return o

func _apply() -> void:
	for key in idx:
		var i: int = idx[key]
		var a: Vector3 = cur.get(key, Vector3.ZERO)
		var side := 0.0
		if key.ends_with(".R"):
			side = 1.0
		elif key.ends_with(".L"):
			side = -1.0
		var z := a.y * side if side != 0.0 else a.y
		var inv: Basis = ref_inv[i]
		var q: Quaternion = ref_local[i]
		var qy := Quaternion((inv * Vector3.UP).normalized(), a.z)
		var qx := Quaternion((inv * Vector3.RIGHT).normalized(), a.x)
		var qz := Quaternion((inv * Vector3.BACK).normalized(), z)
		skel.set_bone_pose_rotation(i, q * qy * qx * qz)
	if idx.has("hips"):
		skel.set_bone_pose_position(idx["hips"], hips_rest + Vector3(0, hips_y, 0))
