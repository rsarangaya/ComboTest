extends CanvasLayer
# GTA-style HUD: a minimap bottom left that turns with the camera (player arrow, north marker, blips that stick to the edge), the
# health, armour and special bars under it (the yellow bar is your slide boost recharging), cash top right with the last bonus under
# it, a black help box top left, subtitles for moves along the bottom, a big red WASTED, and a click-to-play box while the mouse is free.

const P := preload("res://scripts/player.gd")

var player
var rig
var level
var font: FontVariation
var font_money: FontVariation
var root: Control
var map: Control
var bars: Control
var money_lbl: Label
var add_lbl: Label
var help_box: PanelContainer
var help: Label
var sub_lbl: Label
var wasted_lbl: Label
var card: PanelContainer
var help_t := 14.0
var wasted_t := 0.0
var last_event_t := 0.0
var map_t := 0.0
var shot := false                          # ?shot=1: no click-to-play box or help, for screenshots

const MAP_W := 300.0
const MAP_H := 180.0
const C_SEA := Color("3a6488")
const C_BEACH := Color("b9a877")
const C_LAND := Color("5b7650")
const C_HILL := Color("6d8a5e")
const C_ROAD := Color("9c9c9c")
const C_BUILD := Color("d9d9d9")
const C_EDGE := Color(0.1, 0.1, 0.1, 0.9)

func _ready() -> void:
	layer = 2
	font = FontVariation.new()
	font.base_font = ThemeDB.fallback_font
	font.variation_embolden = 0.5
	font_money = FontVariation.new()
	font_money.base_font = ThemeDB.fallback_font
	font_money.variation_embolden = 1.2
	font_money.spacing_glyph = 1
	root = Control.new()
	root.set_anchors_preset(Control.PRESET_FULL_RECT)
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(root)
	map = Control.new()
	map.clip_contents = true
	map.size = Vector2(MAP_W, MAP_H)
	map.mouse_filter = Control.MOUSE_FILTER_IGNORE
	map.draw.connect(_draw_map)
	root.add_child(map)
	bars = Control.new()
	bars.size = Vector2(MAP_W, 10)
	bars.mouse_filter = Control.MOUSE_FILTER_IGNORE
	bars.draw.connect(_draw_bars)
	root.add_child(bars)
	money_lbl = _label(font_money, 40, Color("f0f0f0"), 10)
	add_lbl = _label(font_money, 28, Color("7ecf6a"), 8)
	sub_lbl = _label(font, 26, Color.WHITE, 7)
	wasted_lbl = _label(font_money, 96, Color("c8282d"), 14)
	wasted_lbl.text = "Ya dead idiot"
	help_box = _box(Color(0, 0, 0, 0.72))
	help = _label(font, 17, Color.WHITE, 0, help_box)
	help.text = "Move  WASD    Look  MOUSE    Jump  SPACE\nSprint  SHIFT    Slide / crouch  C\nHold SPACE into a wall to climb, tap it to kick off\nCamera  V    Respawn  R    This box  H"
	card = _box(Color(0, 0, 0, 0.78))
	var v := VBoxContainer.new()
	v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	card.add_child(v)
	var t1 := _label(font_money, 44, Color.WHITE, 10, v)
	t1.text = "Click to play"
	t1.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var t2 := _label(font, 18, Color("d0d0d0"), 4, v)
	t2.text = "Sprint, slide down the ramps, climb the rooftops. Esc frees the mouse."
	t2.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER

func _box(c: Color) -> PanelContainer:
	var p := PanelContainer.new()
	var sb := StyleBoxFlat.new()
	sb.bg_color = c
	sb.set_corner_radius_all(4)
	sb.set_content_margin_all(14)
	p.add_theme_stylebox_override("panel", sb)
	p.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(p)
	return p

func _label(f: Font, size: int, c: Color, ow: int, parent: Node = null) -> Label:
	var l := Label.new()
	l.add_theme_font_override("font", f)
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", c)
	l.add_theme_color_override("font_outline_color", Color(0, 0, 0))
	l.add_theme_constant_override("outline_size", ow)
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	(parent if parent else root).add_child(l)
	return l

func _process(dt: float) -> void:
	var vs := root.get_viewport_rect().size
	map.position = Vector2(28, vs.y - 34 - MAP_H)
	bars.position = Vector2(28, vs.y - 28)
	map_t -= dt
	if map_t <= 0.0:                            # the minimap redraws 30 times a second, not every frame
		map_t = 1.0 / 30.0
		map.queue_redraw()
		bars.queue_redraw()
	# cash, top right
	money_lbl.text = "$%d" % int(player.money)
	money_lbl.position = Vector2(vs.x - 32 - money_lbl.get_minimum_size().x, 22)
	var ct: float = player.cash_t
	add_lbl.visible = ct > 0.0
	if ct > 0.0:
		add_lbl.text = "+$%d" % int(player.cash_add)
		add_lbl.modulate.a = clampf(ct / 0.5, 0.0, 1.0)
		add_lbl.position = Vector2(vs.x - 32 - add_lbl.get_minimum_size().x, 70)
	# help box, top left: shown at the start and on H
	if Input.is_action_just_pressed("help"):
		help_t = 0.0 if help_t > 0.0 else 9999.0
	help_t -= dt
	help_box.visible = help_t > 0.0
	help_box.modulate.a = clampf(help_t, 0.0, 1.0)
	help_box.position = Vector2(28, 24)
	# subtitles for moves, and WASTED
	var ev: String = player.event_name
	var et: float = player.event_t
	if ev == "WASTED" and et > last_event_t:
		wasted_t = 2.5
	last_event_t = et
	wasted_t -= dt
	wasted_lbl.visible = wasted_t > 0.0
	if wasted_t > 0.0:
		var ws := wasted_lbl.get_minimum_size()
		wasted_lbl.position = Vector2(vs.x * 0.5 - ws.x * 0.5, vs.y * 0.42 - ws.y * 0.5)
		wasted_lbl.modulate.a = clampf(wasted_t, 0.0, 1.0)
	sub_lbl.visible = et > 0.0 and ev != "" and ev != "WASTED"
	if sub_lbl.visible:
		var bonus: int = P.BONUS.get(ev, 0)
		sub_lbl.text = ev.capitalize() + ("   +$%d" % bonus if bonus > 0 else "")
		sub_lbl.modulate.a = clampf(et / 0.3, 0.0, 1.0)
		var ss := sub_lbl.get_minimum_size()
		sub_lbl.position = Vector2(vs.x * 0.5 - ss.x * 0.5, vs.y - 92)
	# click to play
	card.visible = Input.mouse_mode != Input.MOUSE_MODE_CAPTURED and not shot
	if shot:
		help_t = 0.0
	if card.visible:
		var cs := card.get_combined_minimum_size()
		card.position = Vector2(vs.x * 0.5 - cs.x * 0.5, vs.y * 0.42 - cs.y * 0.5)

# ── minimap ────────────────────────────────────────────────────────────────

func _draw_map() -> void:
	var p: Vector3 = player.vis_pos()
	var yaw: float = player.yaw
	var hs: float = player.hspeed()
	var s := lerpf(1.5, 0.75, clampf(hs / 22.0, 0.0, 1.0))           # zooms out with speed, like the radar in a car
	var centre := Vector2(MAP_W * 0.5, MAP_H * 0.64)
	var me := Vector2(p.x, p.z)
	map.draw_rect(Rect2(Vector2.ZERO, map.size), C_SEA)
	map.draw_set_transform(centre, yaw, Vector2(s, s))
	map.draw_circle(-me, 238.0, C_BEACH)
	map.draw_circle(-me, 232.0, C_LAND)
	if level:
		for kind in ["hill", "road", "building"]:
			var col: Color = {"hill": C_HILL, "road": C_ROAD, "building": C_BUILD}[kind]
			for c in level.map_circles:
				if c[2] == kind:
					map.draw_circle(c[0] - me, c[1], col)
			for poly in level.map_polys:
				if poly[1] == kind:
					var pts: PackedVector2Array = poly[0]
					var q := PackedVector2Array()
					for v in pts:
						q.append(v - me)
					map.draw_colored_polygon(q, col)
					if kind == "building":
						q.append(q[0])
						map.draw_polyline(q, Color(0.55, 0.55, 0.55), 1.0 / s)
	map.draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)
	# blips: on the map, or pinned to its edge in their direction
	if level:
		for b in level.blips:
			var rel: Vector2 = (b[0] - me).rotated(yaw) * s
			var at := _edge(centre, rel, 9.0)
			map.draw_circle(at, 6.0, Color(0, 0, 0, 0.85))
			map.draw_circle(at, 4.5, b[1])
	# north
	var n := _edge(centre, Vector2(0, -1).rotated(yaw) * 2000.0, 12.0)
	map.draw_circle(n, 10.0, Color(0, 0, 0, 0.8))
	map.draw_string(font, n + Vector2(-5, 5), "N", HORIZONTAL_ALIGNMENT_LEFT, -1, 14, Color.WHITE)
	# the player: an arrow pointing where the character faces
	var face: float = rig.face if rig else yaw
	var a := yaw - face
	var tri := PackedVector2Array([Vector2(0, -10), Vector2(7, 7), Vector2(0, 3), Vector2(-7, 7)])
	var out := PackedVector2Array()
	for v in tri:
		out.append(centre + v.rotated(a))
	var edge := out.duplicate()
	edge.append(out[0])
	map.draw_colored_polygon(out, Color.WHITE)
	map.draw_polyline(edge, Color(0, 0, 0), 1.5)
	map.draw_rect(Rect2(Vector2.ZERO, map.size), C_EDGE, false, 2.0)

func _edge(centre: Vector2, rel: Vector2, inset: float) -> Vector2:
	var p := centre + rel
	var lo := Vector2(inset, inset)
	var hi := map.size - Vector2(inset, inset)
	if p.x >= lo.x and p.x <= hi.x and p.y >= lo.y and p.y <= hi.y:
		return p
	var k := 1.0
	if rel.x > 0.0: k = minf(k, (hi.x - centre.x) / rel.x)
	if rel.x < 0.0: k = minf(k, (lo.x - centre.x) / rel.x)
	if rel.y > 0.0: k = minf(k, (hi.y - centre.y) / rel.y)
	if rel.y < 0.0: k = minf(k, (lo.y - centre.y) / rel.y)
	return centre + rel * k

func _draw_bars() -> void:
	var w := MAP_W
	var h := 8.0
	var gap := 3.0
	var hw := w * 0.5 - gap
	var qw := w * 0.25 - gap
	var hp: float = player.hp
	var ready := 1.0 - clampf(player.slide_cd / 1.5, 0.0, 1.0)
	bars.draw_rect(Rect2(0, 0, hw, h), Color(0.12, 0.25, 0.12, 0.85))
	bars.draw_rect(Rect2(0, 0, hw * clampf(hp / 100.0, 0.0, 1.0), h), Color("57b04a") if hp > 30.0 else Color("c8282d"))
	bars.draw_rect(Rect2(hw + gap, 0, qw, h), Color(0.1, 0.2, 0.3, 0.85))
	bars.draw_rect(Rect2(hw + qw + gap * 2.0, 0, qw, h), Color(0.3, 0.25, 0.05, 0.85))
	bars.draw_rect(Rect2(hw + qw + gap * 2.0, 0, qw * ready, h), Color("f0c419"))
