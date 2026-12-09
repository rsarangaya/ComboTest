extends CanvasLayer
# Metaphor-style HUD: slanted black and crimson panels, heavy italic type. Speed and movement state bottom left, a big callout for
# slides, mantles and wall kicks, the controls top left, and a click-to-play card while the mouse is free.

var player
var font: FontVariation
var root: Control
var speed_panel: Polygon2D
var speed_slash: Polygon2D
var speed_lbl: Label
var unit_lbl: Label
var state_lbl: Label
var state_tag: Polygon2D
var event_lbl: Label
var help: Label
var card: Control
var card_bg: Polygon2D
var card_lbl: Label
var card_sub: Label
var shown_event := ""
var pop := 0.0

func _ready() -> void:
	layer = 2
	font = FontVariation.new()
	font.base_font = ThemeDB.fallback_font
	font.variation_embolden = 1.0
	font.variation_transform = Transform2D(Vector2(1, 0), Vector2(-0.24, 1), Vector2.ZERO)
	root = Control.new()
	root.set_anchors_preset(Control.PRESET_FULL_RECT)
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(root)
	speed_panel = _poly(Color(0.05, 0.04, 0.08, 0.86))
	speed_slash = _poly(Color("d23a45"))
	state_tag = _poly(Color("d23a45"))
	speed_lbl = _label(64, Color.WHITE)
	unit_lbl = _label(20, Color("e0ad4a"))
	state_lbl = _label(22, Color.WHITE)
	event_lbl = _label(58, Color.WHITE, Color("d23a45"), 14)
	help = _label(15, Color(1, 1, 1, 0.92), Color(0.05, 0.04, 0.08), 6)
	help.text = "WASD move   MOUSE look   SPACE jump (hold into a wall to climb, tap to kick off)\nSHIFT sprint   C slide / crouch   V camera   R respawn"
	card = Control.new()
	card.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(card)
	card_bg = Polygon2D.new()
	card_bg.color = Color(0.05, 0.04, 0.08, 0.9)
	card.add_child(card_bg)
	card_lbl = _label(54, Color.WHITE, Color("d23a45"), 10, card)
	card_lbl.text = "CLICK TO PLAY"
	card_sub = _label(18, Color("e0ad4a"), Color(0.05, 0.04, 0.08), 4, card)
	card_sub.text = "Sprint, slide down the ramps, mantle the rooftops, climb the spire"

func _poly(c: Color) -> Polygon2D:
	var p := Polygon2D.new()
	p.color = c
	root.add_child(p)
	return p

func _label(size: int, c: Color, outline := Color(0.05, 0.04, 0.08), ow := 8, parent: Node = null) -> Label:
	var l := Label.new()
	l.add_theme_font_override("font", font)
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", c)
	l.add_theme_color_override("font_outline_color", outline)
	l.add_theme_constant_override("outline_size", ow)
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	(parent if parent else root).add_child(l)
	return l

func _process(dt: float) -> void:
	var vs := root.get_viewport_rect().size
	var hs: float = player.hspeed()
	# speed block, bottom left
	var x0 := 36.0
	var y0 := vs.y - 40.0
	speed_panel.polygon = PackedVector2Array([Vector2(x0, y0 - 92), Vector2(x0 + 300, y0 - 92), Vector2(x0 + 276, y0), Vector2(x0 - 24, y0)])
	speed_slash.polygon = PackedVector2Array([Vector2(x0 + 300, y0 - 92), Vector2(x0 + 318, y0 - 92), Vector2(x0 + 294, y0), Vector2(x0 + 276, y0)])
	speed_lbl.text = "%.1f" % hs
	speed_lbl.position = Vector2(x0 + 6, y0 - 96)
	unit_lbl.text = "M/S   %d KM/H" % int(hs * 3.6)
	unit_lbl.position = Vector2(x0 + 2, y0 - 30)
	var stn: String = player.state_name()
	state_lbl.text = stn
	var tw := state_lbl.get_minimum_size().x
	state_tag.polygon = PackedVector2Array([Vector2(x0 + 4, y0 - 128), Vector2(x0 + 34 + tw, y0 - 128), Vector2(x0 + 24 + tw, y0 - 98), Vector2(x0 - 6, y0 - 98)])
	state_lbl.position = Vector2(x0 + 12, y0 - 129)
	# callout
	var ev: String = player.event_name
	var et: float = player.event_t
	if et > 0.0 and ev != "" and ev != shown_event:
		shown_event = ev
		pop = 1.0
	if et <= 0.0:
		shown_event = ""
	pop = maxf(pop - dt * 5.0, 0.0)
	event_lbl.text = ev + "!"
	event_lbl.visible = et > 0.0 and ev != ""
	event_lbl.modulate.a = clampf(et / 0.35, 0.0, 1.0)
	var esz := event_lbl.get_minimum_size()
	event_lbl.pivot_offset = esz * 0.5
	event_lbl.scale = Vector2.ONE * (1.0 + pop * 0.45)
	event_lbl.position = Vector2(vs.x * 0.5 - esz.x * 0.5 + (1.0 - clampf(et / 1.1, 0.0, 1.0)) * 40.0, vs.y * 0.7)
	help.position = Vector2(24, 18)
	# click to play
	var free := Input.mouse_mode != Input.MOUSE_MODE_CAPTURED
	card.visible = free
	if free:
		var cw := 640.0
		var c := Vector2(vs.x * 0.5, vs.y * 0.45)
		card_bg.polygon = PackedVector2Array([c + Vector2(-cw * 0.5 + 30, -70), c + Vector2(cw * 0.5 + 30, -70), c + Vector2(cw * 0.5 - 30, 70), c + Vector2(-cw * 0.5 - 30, 70)])
		var ls := card_lbl.get_minimum_size()
		card_lbl.position = c - Vector2(ls.x * 0.5, 58)
		var ss := card_sub.get_minimum_size()
		card_sub.position = c + Vector2(-ss.x * 0.5, 18)
