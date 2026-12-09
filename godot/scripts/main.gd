extends Node3D
# Builds the whole game at start: input map, sky and light, the level, the player with its character and camera, the HUD and the screen pass.

const Level := preload("res://scripts/level.gd")
const Player := preload("res://scripts/player.gd")
const Rig := preload("res://scripts/rig.gd")
const Cam := preload("res://scripts/cam.gd")
const Hud := preload("res://scripts/hud.gd")
const SKY := preload("res://shaders/sky.gdshader")
const POST := preload("res://shaders/post.gdshader")

var player: CharacterBody3D
var post: ShaderMaterial

func _ready() -> void:
	_inputs()
	_environment()
	var level: Node3D = Level.new()
	add_child(level)
	player = Player.new()
	add_child(player)
	var rig: Node3D = Rig.new()
	rig.player = player
	add_child(rig)
	var cam: Node3D = Cam.new()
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
	var hud: CanvasLayer = Hud.new()
	hud.player = player
	hud.rig = rig
	hud.level = level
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

func _process(_dt: float) -> void:
	var hs: float = player.hspeed()
	post.set_shader_parameter("speed", clampf((hs - 10.5) / 9.0, 0.0, 1.0))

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
	sun.directional_shadow_max_distance = 70.0
	sun.shadow_bias = 0.05
	sun.shadow_normal_bias = 1.5
	add_child(sun)
