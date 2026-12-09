extends SceneTree
func _initialize() -> void:
	var s: PackedScene = load("res://models/" + (OS.get_cmdline_user_args()[0] if OS.get_cmdline_user_args().size() > 0 else "player") + ".glb")
	var n := s.instantiate()
	_walk(n, 0)
	quit()
func _walk(n: Node, d: int) -> void:
	var line := "  ".repeat(d) + n.name + " (" + n.get_class() + ")"
	if n is MeshInstance3D:
		var m: Mesh = n.mesh
		line += " surfaces %d skin %s blend %d" % [m.get_surface_count(), str(n.skin != null), m.get_blend_shape_count()]
		for i in m.get_surface_count():
			var mat = m.surface_get_material(i)
			if mat is StandardMaterial3D:
				line += "\n" + "  ".repeat(d + 2) + "%s tex=%s transp=%d cull=%d" % [mat.resource_name, str(mat.albedo_texture != null), mat.transparency, mat.cull_mode]
	if n is Skeleton3D:
		line += " bones %d: %s ..." % [n.get_bone_count(), ", ".join(PackedStringArray([n.get_bone_name(0), n.get_bone_name(1), n.get_bone_name(2)]))]
	print(line)
	if d < 4:
		for c in n.get_children():
			_walk(c, d + 1)
