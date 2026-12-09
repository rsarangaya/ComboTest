extends Node3D
# Over-the-shoulder camera (V switches to first person). Follows the interpolated player position, pulls in when a wall is in the way,
# widens the field of view with speed, dips on hard landings and leans into strafes and slides.

const P := preload("res://scripts/player.gd")

var player
var rig: Node3D
var cam: Camera3D
var first := false
var fov := 76.0
var dip := 0.0
var dip_v := 0.0
var roll := 0.0
var dist := 3.4
var bob := 0.0
var watch: Node3D = null                   # ?watch=n: look at NPC n from the side (checking animation)
var close := 0.0                          # ?close=1 pulls the camera in (screenshots of the character)

func _ready() -> void:
	top_level = true
	cam = Camera3D.new()
	cam.near = 0.1
	cam.far = 1600.0
	cam.current = true
	add_child(cam)

func _process(dt: float) -> void:
	if Input.is_action_just_pressed("view"):
		first = not first
	if rig:
		rig.visible = not first
	var p: Vector3 = player.vis_pos()
	var hs: float = player.hspeed()
	var stn: int = player.st
	if player.impact > 0.0:
		dip_v -= minf(player.impact, 22.0) * 0.07
		player.impact = 0.0
	var sdt := minf(dt, 1.0 / 30.0)                  # long frames (a hitch, a background tab) must not blow the spring up
	dip_v += (-dip * 140.0 - dip_v * 15.0) * sdt
	dip += dip_v * sdt
	dip = clampf(dip, -0.6, 0.3)
	var crouch: float = player.crouch_amt
	var eye := lerpf(1.62, 0.98, crouch)
	if stn == P.GROUND and hs > 1.0 and first:
		bob += dt * hs * 1.25
	var bob_y := sin(bob * 2.0) * 0.035 * clampf(hs / 9.0, 0.0, 1.0) if first else 0.0
	var pivot := p + Vector3.UP * (eye + dip + bob_y)
	var lean: float = -player.inp.x * 0.035
	if stn == P.SLIDE:
		lean += 0.06
	if stn == P.CLIMB:
		lean = 0.0
	roll = lerpf(roll, lean, 1.0 - exp(-dt * 8.0))
	var b := Basis.from_euler(Vector3(player.pitch, player.yaw, roll))
	if first:
		cam.global_transform = Transform3D(b, pivot)
	else:
		var right := b.x
		var back := b.z
		var base := pivot + right * 0.5 - Vector3.UP * 0.1
		var want := 3.2 + clampf(hs - 6.0, 0.0, 14.0) * 0.06
		if close > 0.0:
			want = close
			base -= right * 0.5 + Vector3.UP * 0.1
		var q := PhysicsRayQueryParameters3D.create(base, base + back * (want + 0.3))
		q.exclude = [player.get_rid()]
		var hit := get_world_3d().direct_space_state.intersect_ray(q)
		var lim := want
		if not hit.is_empty():
			lim = maxf(base.distance_to(hit.position) - 0.3, 0.4)
		dist = lim if lim < dist else lerpf(dist, lim, 1.0 - exp(-dt * 5.0))
		cam.global_transform = Transform3D(b, base + back * dist)
	if watch:
		var wp := watch.global_position + Vector3.UP * 0.9
		var side := Basis(Vector3.UP, float(watch.get("yaw")) + PI * 0.5) * Vector3(0, 0, -3.2)
		cam.global_transform = Transform3D(Basis(), wp + side + Vector3.UP * 0.3).looking_at(wp, Vector3.UP)
	var target := 76.0 + clampf((hs - 6.5) * 1.3, 0.0, 20.0)
	if stn == P.SLIDE:
		target += 4.0
	fov = lerpf(fov, target, 1.0 - exp(-dt * 6.0))
	cam.fov = fov
