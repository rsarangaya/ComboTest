extends Node3D
# Builds the whole game at start: input map, sky and light, the level, the player with its character and camera, the HUD and the screen pass.

const Level := preload("res://scripts/level.gd")
const Player := preload("res://scripts/player.gd")
const Character := preload("res://scripts/character.gd")
const Npc := preload("res://scripts/npc.gd")
# town NPCs: model, role, height, gait, walking speed
const NPCS := [
	["npc_police_officer", "Police officer", 1.06, "normal", 1.2], ["npc_police_officer_f", "Police officer", 1.1, "normal", 1.2],
	["npc_office_worker", "Office worker", 1.06, "normal", 1.45], ["npc_elderly_man", "Elderly man", 1.02, "elderly", 0.75],
	["npc_elderly_woman", "Elderly woman", 1.02, "elderly", 0.7], ["npc_child", "Child", 1.0, "child", 1.6],
	["npc_student", "Student", 1.08, "normal", 1.35], ["npc_jogger", "Jogger", 1.06, "jog", 3.4],
	["npc_shop_clerk", "Shop clerk", 1.08, "normal", 1.25], ["npc_skater", "Skater", 1.08, "normal", 1.5],
]
const Cam := preload("res://scripts/cam.gd")
const Hud := preload("res://scripts/hud.gd")
const Sfx := preload("res://scripts/sfx.gd")
const SKY := preload("res://shaders/sky.gdshader")
const POST := preload("res://shaders/post.gdshader")

var player: CharacterBody3D
var rig_node: Node3D
var hud_node: CanvasLayer
var cam_node: Node3D
var people_list: Array = []
var post: ShaderMaterial

func _ready() -> void:
	_inputs()
	_environment()
	var level: Node3D = Level.new()
	add_child(level)
	var sfx: Node = Sfx.new()
	add_child(sfx)
	player = Player.new()
	player.sfx = sfx
	add_child(player)
	var rig: Node3D = Character.new()
	add_child(rig)
	rig.setup(load("res://models/player.glb"), 1.08)
	rig.driver = player
	rig_node = rig
	var cam: Node3D = Cam.new()
	cam_node = cam
	cam.player = player
	cam.rig = rig
	add_child(cam)
	var layer := CanvasLayer.new()
	layer.layer = 1
	add_child(layer)
	var rect := ColorRect.new()
	rect.set_anchors_preset(Control.PRESET_FULL_RECT)
	rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	post = ShaderMaterial.new()
	post.shader = POST
	rect.material = post
	layer.add_child(rect)
	var people: Array = []
	for k in NPCS.size():
		var d: Array = NPCS[k]
		var npc: Node3D = Npc.new()
		add_child(npc)
		npc.setup(load("res://models/" + d[0] + ".glb"), d[1], d[2], d[3], d[4], 100 + k)
		npc.player = player
		people.append(npc)
	for npc in people:
		npc.others = people
	people_list = people
	var hud: CanvasLayer = Hud.new()
	hud.player = player
	hud.rig = rig
	hud.level = level
	hud_node = hud
	add_child(hud)
	_debug_at.call_deferred()

# ?at=x,y,z,yaw,pitch in the page address puts the player there (for checking views)
func _debug_at() -> void:
	if not OS.has_feature("web"):
		return
	var q := str(JavaScriptBridge.eval("location.search"))
	var i := q.find("at=")
	if i < 0:
		return
	var v := q.substr(i + 3).split("&")[0].split(",")
	if v.size() < 3:
		return
	player.global_position = Vector3(v[0].to_float(), v[1].to_float(), v[2].to_float())
	player.prev_pos = player.global_position
	player.cur_pos = player.global_position
	if v.size() > 3: player.yaw = deg_to_rad(v[3].to_float())
	if v.size() > 4: player.pitch = deg_to_rad(v[4].to_float())
	var wi := q.find("watch=")
	if wi >= 0:
		cam_node.watch = people_list[clampi(q.substr(wi + 6).split("&")[0].to_int(), 0, people_list.size() - 1)]
	if q.find("close=1") >= 0:
		cam_node.close = 1.1
	if q.find("shot=1") >= 0:
		hud_node.shot = true
	if q.find("turn=1") >= 0:                        # face the camera, for looking at the character
		rig_node.started = true
		rig_node.face = player.yaw + PI
		var ri := q.find("rot=")
		if ri >= 0:
			rig_node.face += deg_to_rad(q.substr(ri + 4).split("&")[0].to_float())

var res_scale := 1.0
var fps_t := 0.0
var fps_low := 0
var fps_high := 0

func _process(dt: float) -> void:
	var hs: float = player.hspeed()
	post.set_shader_parameter("speed", clampf((hs - 10.5) / 9.0, 0.0, 1.0))
	# adaptive resolution: if frames come in slow, render the 3D a little smaller (the HUD stays sharp); creep back up when there is room
	fps_t += dt
	if fps_t >= 1.0:
		fps_t = 0.0
		var fps := Engine.get_frames_per_second()
		fps_low = fps_low + 1 if fps < 50.0 else 0
		fps_high = fps_high + 1 if fps > 58.0 else 0
		if fps_low >= 2 and res_scale > 0.6:
			res_scale = maxf(res_scale - 0.1, 0.6)
			fps_low = 0
		elif fps_high >= 5 and res_scale < 1.0:
			res_scale = minf(res_scale + 0.05, 1.0)
			fps_high = 0
		get_viewport().scaling_3d_scale = res_scale

func _unhandled_input(e: InputEvent) -> void:
	if e is InputEventMouseButton and e.pressed and Input.mouse_mode != Input.MOUSE_MODE_CAPTURED:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	elif e is InputEventKey and e.pressed and e.physical_keycode == KEY_ESCAPE:
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE

func _inputs() -> void:
	var map := {
		"fwd": [KEY_W, KEY_UP], "back": [KEY_S, KEY_DOWN], "left": [KEY_A, KEY_LEFT], "right": [KEY_D, KEY_RIGHT],
		"jump": [KEY_SPACE], "sprint": [KEY_SHIFT], "crouch": [KEY_C], "view": [KEY_V], "respawn": [KEY_R], "help": [KEY_H],
	}
	for action in map:
		if not InputMap.has_action(action):
			InputMap.add_action(action)
		for k in map[action]:
			var e := InputEventKey.new()
			e.physical_keycode = k
			InputMap.action_add_event(action, e)

func _environment() -> void:
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	var sky := Sky.new()
	var sm := ShaderMaterial.new()
	sm.shader = SKY
	sky.sky_material = sm
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.6, 0.64, 0.86)
	env.ambient_light_energy = 0.32
	env.reflected_light_source = Environment.REFLECTION_SOURCE_DISABLED
	env.tonemap_mode = Environment.TONE_MAPPER_LINEAR
	env.fog_enabled = true
	env.fog_light_color = Color(0.74, 0.8, 0.96)
	env.fog_density = 0.0011
	env.fog_sky_affect = 0.0
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-50, -35, 0)
	sun.light_color = Color(1.0, 0.95, 0.86)
	sun.light_energy = 0.74
	sun.shadow_enabled = true
	sun.directional_shadow_max_distance = 60.0
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
	sun.directional_shadow_split_1 = 0.25
	sun.shadow_bias = 0.05
	sun.shadow_normal_bias = 1.5
	add_child(sun)
