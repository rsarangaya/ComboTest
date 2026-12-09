extends Node3D
# A town NPC: walks between points on the plaza and the four paths, stops to idle, keeps clear of the fountain, other people and the
# player. It drives a character.gd with the same fields the player offers. The jogger runs laps round the plaza instead.

const Character := preload("res://scripts/character.gd")

var velocity := Vector3.ZERO
var st := 0                         # always GROUND
var crouch_amt := 0.0
var inp := Vector2.ZERO
var yaw := 0.0
var m_from := Vector3.ZERO
var m_to := Vector3.ZERO
var wall_n := Vector3.ZERO
var land_clock := 9.0
var land_speed := 0.0

var role := ""
var gait := "normal"
var walk_speed := 1.3
var target := Vector3.ZERO
var wait := 0.0
var others: Array = []
var player: Node3D
var body: Node3D
var rng := RandomNumberGenerator.new()
var lap_a := 0.0

func setup(model: PackedScene, role_name: String, height: float, g: String, speed: float, seed: int) -> void:
	role = role_name
	gait = g
	walk_speed = speed
	rng.seed = seed
	body = Character.new()
	add_child(body)
	body.setup(model, height)
	body.driver = self
	body.gait = g
	body.speed_ref = 8.8
	position = _random_point()
	lap_a = rng.randf() * TAU
	target = _random_point()
	wait = rng.randf_range(0.0, 3.0)

func vis_pos() -> Vector3:
	return global_position

func _random_point() -> Vector3:
	if rng.randf() < 0.55:                          # somewhere on the plaza
		var a := rng.randf() * TAU
		var r := rng.randf_range(4.6, 15.0)
		return Vector3(cos(a) * r, 0, sin(a) * r)
	var d := rng.randi() % 4                        # or along one of the paths
	var along := rng.randf_range(17.0, 70.0)
	var off := rng.randf_range(-1.8, 1.8)
	match d:
		0: return Vector3(off, 0, along)
		1: return Vector3(off, 0, -along)
		2: return Vector3(along, 0, off)
		_: return Vector3(-along, 0, off)

func _physics_process(dt: float) -> void:
	var pos := global_position
	var want := Vector3.ZERO
	if gait == "jog":                               # laps of the plaza
		lap_a += dt * walk_speed / 12.5
		target = Vector3(cos(lap_a) * 12.5, 0, sin(lap_a) * 12.5)
		want = (target - pos)
		want.y = 0
		want = want.normalized() * walk_speed if want.length() > 0.05 else Vector3.ZERO
	elif wait > 0.0:
		wait -= dt
	else:
		var to := target - pos
		to.y = 0
		if to.length() < 0.6:
			wait = rng.randf_range(2.0, 7.0)
			target = _random_point()
		else:
			want = to.normalized() * walk_speed
	# keep clear of the fountain, other people and the player
	var push := Vector3.ZERO
	var fd := Vector2(pos.x, pos.z).length()
	if fd < 4.4:
		push += Vector3(pos.x, 0, pos.z).normalized() * (4.4 - fd) * 3.0
		if want.length() > 0.01:                    # walk round it, not into it
			var tang := Vector3(-pos.z, 0, pos.x).normalized()
			if tang.dot(want) < 0.0:
				tang = -tang
			want = want.lerp(tang * want.length(), 0.7)
	for o in others:
		if o == self:
			continue
		var d: Vector3 = pos - (o as Node3D).global_position
		d.y = 0
		var l := d.length()
		if l < 0.9 and l > 0.001:
			push += d / l * (0.9 - l) * 4.0
	if player:
		var dp: Vector3 = pos - player.global_position
		dp.y = 0
		var lp := dp.length()
		if lp < 1.1 and lp > 0.001:
			push += dp / lp * (1.1 - lp) * 6.0
	var v := want + push
	velocity = velocity.lerp(v, 1.0 - exp(-dt * 6.0))
	global_position = pos + velocity * dt
	global_position.y = 0.0
	if velocity.length() > 0.2:
		yaw = atan2(-velocity.x, -velocity.z)
	land_clock += dt
