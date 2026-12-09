extends CharacterBody3D
# Apex-style movement: Source-engine ground acceleration and friction, sprint, slides with a boost that carry speed downhill,
# slide jumps, air strafing, coyote time and jump buffering, wall climbs that end in a mantle, wall kicks and jump pads.
# The body steps at 60 Hz; the camera and the character draw from a position interpolated between steps, so motion is smooth
# at any refresh rate.

const GRAV := 19.0
const JUMP_V := 6.6
const RUN := 6.2
const SPRINT := 8.8
const CROUCH_SPD := 3.4
const ACCEL := 12.0
const FRICTION := 7.5
const STOP_SPEED := 3.0
const AIR_ACCEL := 60.0
const AIR_CAP := 1.0
const SLIDE_MIN := 6.4
const SLIDE_BOOST := 3.4
const SLIDE_DECEL := 2.4
const SLIDE_EXIT := 3.8
const SLIDE_TURN := 1.6
const MAX_H := 26.0
const STAND_H := 1.8
const CROUCH_H := 1.05
const RADIUS := 0.38
const COYOTE := 0.12
const BUFFER := 0.15
const CLIMB_TIME := 0.95

enum { GROUND, AIR, SLIDE, MANTLE, CLIMB }
const NAMES := ["RUN", "AIR", "SLIDE", "MANTLE", "CLIMB"]

var st: int = AIR
var yaw := 0.0
var pitch := -0.12
var sens := 0.0024
var crouched := false
var sprint := false
var coyote := 0.0
var jump_buf := 0.0
var slide_cd := 0.0
var climb_t := 0.0
var climb_ok := true
var wall_n := Vector3.ZERO
var m_from := Vector3.ZERO
var m_to := Vector3.ZERO
var m_t := 0.0
var m_dur := 0.3
var m_exit := Vector3.ZERO
var impact := 0.0
var spawn := Vector3(0, 0.2, 10)
var prev_pos := Vector3.ZERO
var cur_pos := Vector3.ZERO
var wish := Vector3.ZERO
var inp := Vector2.ZERO
var crouch_amt := 0.0
var event_name := ""
var event_t := 0.0
var shape: CapsuleShape3D
var col: CollisionShape3D
var land_clock := 9.0                  # seconds since the last landing, and how hard it was (for the character's squash)
var land_speed := 0.0
var sfx = null                        # sfx.gd, set by main
var step_d := 0.0
var scuff_t := 0.0
const EVENT_SOUND := {"SLIDE": "slide", "SLIDE JUMP": "jump", "MANTLE": "mantle", "CLIMB": "climb", "WALL KICK": "kick", "LAUNCH": "launch", "SPLASH": "splash", "WASTED": "dead"}
var hp := 100.0
var money := 0
var cash_add := 0
var cash_t := 0.0
var hurt_t := 9.0
const BONUS := {"SLIDE": 5, "SLIDE JUMP": 10, "MANTLE": 10, "CLIMB": 5, "WALL KICK": 25, "LAUNCH": 15}

func _ready() -> void:
	shape = CapsuleShape3D.new()
	shape.radius = RADIUS
	shape.height = STAND_H
	col = CollisionShape3D.new()
	col.shape = shape
	col.position.y = STAND_H * 0.5
	add_child(col)
	floor_max_angle = deg_to_rad(52.0)
	floor_snap_length = 0.4
	respawn()

func respawn() -> void:
	global_position = spawn
	velocity = Vector3.ZERO
	yaw = 0.0
	pitch = -0.12
	st = AIR
	prev_pos = spawn
	cur_pos = spawn
	hp = 100.0
	_set_crouch(false)

func _unhandled_input(e: InputEvent) -> void:
	if e is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		var m := e as InputEventMouseMotion
		yaw -= m.relative.x * sens
		pitch = clampf(pitch - m.relative.y * sens, -1.45, 1.3)

func vis_pos() -> Vector3:
	return prev_pos.lerp(cur_pos, Engine.get_physics_interpolation_fraction())

func hspeed() -> float:
	return Vector2(velocity.x, velocity.z).length()

func state_name() -> String:
	if st == GROUND and crouched:
		return "CROUCH"
	if st == GROUND and sprint and hspeed() > RUN + 0.3:
		return "SPRINT"
	return NAMES[st]

func event(n: String) -> void:
	event_name = n
	event_t = 1.1
	_snd(EVENT_SOUND.get(n, ""))
	var b: int = BONUS.get(n, 0)
	if b > 0:
		_snd("cash", -8.0)                                     # cash for style, GTA stunt-bonus style
		money += b
		cash_add = (cash_add if cash_t > 0.0 else 0) + b
		cash_t = 2.0

func _physics_process(dt: float) -> void:
	prev_pos = global_position
	inp = Input.get_vector("left", "right", "fwd", "back")
	wish = Basis(Vector3.UP, yaw) * Vector3(inp.x, 0.0, inp.y)
	if Input.is_action_just_pressed("jump"):
		jump_buf = BUFFER
	if Input.is_action_just_pressed("sprint"):
		sprint = true
	if inp.y > -0.3:
		sprint = false                       # sprint lasts while you push forward, like Apex
	if Input.is_action_just_pressed("respawn"):
		respawn()
		return
	jump_buf -= dt
	land_clock += dt
	cash_t -= dt
	hurt_t += dt
	if hurt_t > 4.0 and hp < 100.0:
		hp = minf(hp + dt * 6.0, 100.0)
	coyote -= dt
	slide_cd -= dt
	event_t -= dt
	var ch := Input.is_action_pressed("crouch")
	var ctap := Input.is_action_just_pressed("crouch")
	match st:
		GROUND: _ground(dt, ch, ctap)
		SLIDE: _slide(dt, ch)
		AIR: _air(dt, ch)
		CLIMB: _climb(dt)
		MANTLE: _mantle(dt)
	if st != MANTLE:
		var vy0 := velocity.y
		move_and_slide()
		_after_move(vy0, ch)
	var h := Vector2(velocity.x, velocity.z)
	if h.length() > MAX_H:
		h = h.normalized() * MAX_H
		velocity.x = h.x
		velocity.z = h.y
	cur_pos = global_position
	crouch_amt = move_toward(crouch_amt, 1.0 if crouched else 0.0, dt * 7.0)
	if global_position.y < -1.6:                 # in the sea
		respawn()
		event("SPLASH")

# ── states ──────────────────────────────────────────────────────────────────

func _ground(dt: float, ch: bool, ctap: bool) -> void:
	if ctap and hspeed() > SLIDE_MIN:
		_start_slide()
		return
	if ch and not crouched:
		_set_crouch(true)
	elif not ch and crouched:
		_set_crouch(false)
	var target := CROUCH_SPD if crouched else (SPRINT if sprint else RUN)
	_friction(dt, FRICTION)
	if wish.length() > 0.01:
		_accel(wish.normalized(), target * minf(wish.length(), 1.0), ACCEL, dt)
	var hs := hspeed()
	if hs > 1.0:                                     # footsteps: stride grows with speed
		step_d += hs * dt
		var stride := 0.75 + hs * 0.13
		if step_d > stride:
			step_d = 0.0
			_snd("step", -10.0 + minf(hs, 9.0) * 0.6 - (6.0 if crouched else 0.0), randf_range(0.9, 1.12))
	if jump_buf > 0.0:
		_jump()
		return
	if wish.length() > 0.3 and is_on_wall():
		_try_mantle(wish.normalized(), 0.6)    # small steps and kerbs: step up without jumping

func _start_slide() -> void:
	_set_crouch(true)
	st = SLIDE
	var h := Vector3(velocity.x, 0.0, velocity.z)
	if slide_cd <= 0.0 and h.length() > 0.1:
		var add := SLIDE_BOOST * clampf(1.0 - (h.length() - SPRINT) / 8.0, 0.0, 1.0)   # less boost when already fast
		velocity += h.normalized() * add
		slide_cd = 1.5
	event("SLIDE")

func _slide(dt: float, ch: bool) -> void:
	var n := get_floor_normal() if is_on_floor() else Vector3.UP
	var g := Vector3.DOWN * GRAV
	velocity += (g - n * g.dot(n)) * dt                    # gravity along the slope: downhill speeds you up
	var h := Vector3(velocity.x, 0.0, velocity.z)
	var sp := h.length()
	var nsp := maxf(sp - (SLIDE_DECEL + sp * 0.06) * dt, 0.0)
	if sp > 0.01:
		h = h / sp * nsp
		if wish.length() > 0.1 and h.dot(wish) > -0.2:
			var ang := h.signed_angle_to(wish, Vector3.UP)
			h = h.rotated(Vector3.UP, clampf(ang, -SLIDE_TURN * dt, SLIDE_TURN * dt))
		velocity.x = h.x
		velocity.z = h.z
	if jump_buf > 0.0:
		event("SLIDE JUMP")
		_jump()
		return
	if not ch or nsp < SLIDE_EXIT:
		st = GROUND
		if not ch:
			_set_crouch(false)

func _air(dt: float, ch: bool) -> void:
	velocity.y -= GRAV * dt
	if wish.length() > 0.05:
		_accel(wish.normalized(), AIR_CAP, AIR_ACCEL, dt)      # air strafing: little control, but turning into it keeps your speed
	if jump_buf > 0.0 and coyote > 0.0:
		_jump()
		return
	if wish.length() > 0.3:
		var dir := wish.normalized()
		if _try_mantle(dir, 2.45):
			return
		if climb_ok and Input.is_action_pressed("jump") and inp.y < -0.3 and velocity.y > -4.0 and _wall_ahead(dir):
			st = CLIMB
			climb_t = 0.0
			climb_ok = false
			event("CLIMB")

func _climb(dt: float) -> void:
	climb_t += dt
	var dir := -wall_n
	if _try_mantle(dir, 2.45):
		return
	if jump_buf > 0.0 and climb_t > 0.12:                  # kick off the wall
		jump_buf = 0.0
		velocity = wall_n * 6.5 + Vector3.UP * 6.2
		st = AIR
		event("WALL KICK")
		return
	if not _wall_ahead(dir) or climb_t > CLIMB_TIME or inp.y > -0.3 or not Input.is_action_pressed("jump"):
		st = AIR
		velocity.y = minf(velocity.y, 2.5)
		return
	velocity = dir * 1.5 + Vector3.UP * lerpf(6.4, 3.4, climb_t / CLIMB_TIME)
	scuff_t -= dt
	if scuff_t <= 0.0:
		scuff_t = 0.17
		_snd("climb", -6.0, randf_range(0.9, 1.15))

func _mantle(dt: float) -> void:
	m_t += dt / m_dur
	var t := clampf(m_t, 0.0, 1.0)
	var a := clampf(t / 0.6, 0.0, 1.0)
	var b := clampf((t - 0.4) / 0.6, 0.0, 1.0)
	b = b * b * (3.0 - 2.0 * b)
	var p := m_from.lerp(m_to, b)
	p.y = lerpf(m_from.y, m_to.y, 1.0 - (1.0 - a) * (1.0 - a))
	global_position = p
	if m_t >= 1.0:
		global_position = m_to
		velocity = m_exit
		st = GROUND
		climb_ok = true

func _after_move(vy0: float, ch: bool) -> void:
	if st == AIR or st == CLIMB:
		if is_on_floor() and vy0 <= 0.0:
			impact = maxf(impact, -vy0)
			land_clock = 0.0
			land_speed = -vy0
			climb_ok = true
			step_d = 0.0
			if -vy0 > 2.5:
				_snd("land", clampf(-14.0 + -vy0 * 1.2, -14.0, 2.0), randf_range(0.9, 1.05))
			if -vy0 > 14.0:                       # a long fall hurts
				hp -= (-vy0 - 14.0) * 9.0
				hurt_t = 0.0
				_snd("hurt")
				if hp <= 0.0:
					respawn()
					event("WASTED")
					return
			if ch and hspeed() > SLIDE_MIN - 1.0:
				_start_slide()
			else:
				st = GROUND
	elif st == GROUND or st == SLIDE:
		if not is_on_floor():
			st = AIR
			coyote = COYOTE

# ── helpers ─────────────────────────────────────────────────────────────────

func _jump() -> void:
	jump_buf = 0.0
	coyote = 0.0
	velocity.y = JUMP_V
	if st != SLIDE:
		_snd("jump", -2.0, randf_range(0.95, 1.08))
	st = AIR
	if crouched:
		_set_crouch(false)

func launch(v: Vector3) -> void:
	velocity = Vector3(velocity.x * 0.5, 0.0, velocity.z * 0.5) + v
	st = AIR
	coyote = 0.0
	global_position.y += 0.1
	event("LAUNCH")

func _snd(n: String, db := 0.0, pitch := 1.0) -> void:
	if sfx and n != "":
		sfx.play(n, db, pitch)

func _friction(dt: float, f: float) -> void:
	var sp := hspeed()
	if sp < 0.01:
		velocity.x = 0.0
		velocity.z = 0.0
		return
	var drop := maxf(sp, STOP_SPEED) * f * dt
	var k := maxf(sp - drop, 0.0) / sp
	velocity.x *= k
	velocity.z *= k

func _accel(dir: Vector3, wishspeed: float, accel: float, dt: float) -> void:
	var cur := Vector3(velocity.x, 0.0, velocity.z).dot(dir)
	var add := wishspeed - cur
	if add <= 0.0:
		return
	var a := minf(accel * dt * maxf(wishspeed, 1.0), add)
	velocity.x += dir.x * a
	velocity.z += dir.z * a

func _set_crouch(on: bool) -> bool:
	if on == crouched:
		return true
	if not on and test_move(global_transform, Vector3.UP * (STAND_H - CROUCH_H + 0.05)):
		return false                                           # no room to stand up
	crouched = on
	shape.height = CROUCH_H if on else STAND_H
	col.position.y = shape.height * 0.5
	return true

func _ray(a: Vector3, b: Vector3) -> Dictionary:
	var q := PhysicsRayQueryParameters3D.create(a, b)
	q.exclude = [get_rid()]
	return get_world_3d().direct_space_state.intersect_ray(q)

func _wall_ahead(dir: Vector3) -> bool:
	var o := global_position + Vector3.UP * 1.2
	var hit := _ray(o, o + dir * (RADIUS + 0.4))
	if hit.is_empty():
		return false
	var n: Vector3 = hit.normal
	if absf(n.y) > 0.3 or n.dot(dir) > -0.5:
		return false
	wall_n = Vector3(n.x, 0.0, n.z).normalized()
	return true

func _room(at: Vector3) -> bool:
	var q := PhysicsShapeQueryParameters3D.new()
	var c := CapsuleShape3D.new()
	c.radius = RADIUS * 0.9
	c.height = CROUCH_H
	q.shape = c
	q.transform = Transform3D(Basis(), at + Vector3.UP * (CROUCH_H * 0.5 + 0.06))
	q.exclude = [get_rid()]
	return get_world_3d().direct_space_state.intersect_shape(q, 1).is_empty()

# a ledge ahead whose top is within reach: pull up onto it
func _try_mantle(dir: Vector3, reach: float) -> bool:
	var feet := global_position
	var hit := {}
	for hgt in [0.3, 0.9, 1.5]:
		var o: Vector3 = feet + Vector3.UP * hgt
		hit = _ray(o, o + dir * (RADIUS + 0.45))
		if not hit.is_empty():
			break
	if hit.is_empty():
		return false
	var n: Vector3 = hit.normal
	if absf(n.y) > 0.35 or n.dot(dir) > -0.4:
		return false
	var into := -Vector3(n.x, 0.0, n.z).normalized()
	var top_from: Vector3 = hit.position + into * 0.45
	top_from.y = feet.y + reach + 0.15
	var h2 := _ray(top_from, top_from + Vector3.DOWN * (reach + 0.1))
	if h2.is_empty():
		return false
	var n2: Vector3 = h2.normal
	if n2.y < 0.75:
		return false
	var top: Vector3 = h2.position
	var rel := top.y - feet.y
	if rel < 0.12 or rel > reach:
		return false
	var target := top + Vector3.UP * 0.03
	if not _room(target):
		return false
	m_from = feet
	m_to = target
	m_t = 0.0
	m_dur = 0.08 + rel * 0.11
	m_exit = into * clampf(hspeed(), 3.5, SPRINT)
	velocity = Vector3.ZERO
	st = MANTLE
	if rel > 0.7:
		event("MANTLE")
	if crouched:
		_set_crouch(false)
	return true
