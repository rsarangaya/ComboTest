extends SceneTree
# Headless check of the movement: runs the real scene and holds keys through scripted phases.
# godot --headless --path godot -s res://tests/movetest.gd --fixed-fps 60

var main: Node
var p
var f := 0
var phase := 0
var pf := 0
var log_lines: Array[String] = []
var peak := 0.0
var states := {}

func _initialize() -> void:
	main = load("res://main.tscn").instantiate()
	root.add_child(main)

func hold(a: String, on: bool) -> void:
	if on: Input.action_press(a)
	else: Input.action_release(a)

func say(s: String) -> void:
	print("[f%d] %s  pos=(%.1f, %.2f, %.1f) v=%.2f st=%s" % [f, s, p.global_position.x, p.global_position.y, p.global_position.z, p.hspeed(), p.state_name()])

func _physics_process(_dt: float) -> bool:
	f += 1
	if p == null:
		p = main.player
	pf += 1
	peak = maxf(peak, p.hspeed())
	states[p.state_name()] = true
	match phase:
		0:   # settle on the ground at spawn, facing -z (toward the fountain)
			if pf == 30: say("spawned"); _next()
		1:   # run forward (south, away from the fountain) without sprint for 1 s
			if pf == 1: p.yaw = PI
			hold("fwd", true)
			if pf == 60: say("run 1 s (expect ~6.2)"); _next()
		2:   # sprint
			if pf == 1: Input.action_press("sprint"); 
			if pf == 2: Input.action_release("sprint")
			if pf == 60: say("sprint (expect ~8.8)"); peak = 0; _next()
		3:   # slide
			if pf == 1: hold("crouch", true)
			if pf == 3: say("slide start (expect ~12)")
			if pf == 40: say("sliding 0.67 s")
			if pf == 41: hold("jump", true)
			if pf == 43: hold("jump", false); say("slide jump")
			if pf == 80: hold("crouch", false); say("landed (peak %.1f)" % peak); _next()
		4:   # stop and turn round, go back to spawn
			hold("fwd", false)
			if pf == 60: p.respawn(); _next()
		5:   # deck ramp: teleport onto the sky deck, face +z and slide down
			if pf == 1:
				p.global_position = Vector3(0, 10.2, -48); p.yaw = PI; p.velocity = Vector3.ZERO
			if pf == 20: hold("fwd", true); Input.action_press("sprint")
			if pf == 21: Input.action_release("sprint")
			if pf == 70: hold("crouch", true); say("deck edge, slide onto ramp")
			if pf == 130: say("halfway down the ramp")
			if pf == 175: say("bottom of the ramp (peak %.1f)" % peak); hold("crouch", false); hold("fwd", false); _next()
		6:   # mantle: run at the climbing wall (x=-24) block 3 (h 3.2) and jump
			if pf == 1:
				p.respawn(); p.global_position = Vector3(-18, 0.1, -3.6); p.yaw = PI * 0.5; p.velocity = Vector3.ZERO
			if pf == 10: hold("fwd", true)
			if pf == 30: hold("jump", true)
			if pf == 34: hold("jump", false)
			if p.st == p.MANTLE and not states.has("m6"): states["m6"] = true; say("mantle started")
			if pf == 90: say("after mantle (expect y ~3.2)"); hold("fwd", false); _next()
		7:   # climb: the 5.6 m block, hold jump into the wall
			if pf == 1:
				p.respawn(); p.global_position = Vector3(-19, 0.1, 2.8); p.yaw = PI * 0.5; p.velocity = Vector3.ZERO
			if pf == 10: hold("fwd", true)
			if pf == 25: hold("jump", true)
			if p.st == p.CLIMB and not states.has("c7"): states["c7"] = true; say("climbing")
			if p.st == p.MANTLE and not states.has("m7"): states["m7"] = true; say("mantle from climb")
			if pf == 140: say("after climb (expect y ~5.6)"); hold("fwd", false); hold("jump", false); _next()
		8:   # jump pad to the deck
			if pf == 1:
				p.respawn(); p.global_position = Vector3(10, 0.3, -50); p.velocity = Vector3.ZERO
			if pf == 150: say("after deck pad (expect y ~10, x within -6..6)"); _next()
		9:
			print("states seen: ", states.keys())
			return true
	return false

func _next() -> void:
	phase += 1
	pf = 0
