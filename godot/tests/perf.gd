extends SceneTree
# Counts what the level puts in front of the renderer: mesh instances, physics bodies, triangles.
func _initialize() -> void:
	var main = load("res://main.tscn").instantiate()
	root.add_child(main)
	await process_frame
	await process_frame
	var mi := 0
	var tris := 0
	var bodies := 0
	var shapes := 0
	var outlined := 0
	var stack: Array = [main]
	while stack.size() > 0:
		var n: Node = stack.pop_back()
		for c in n.get_children(): stack.append(c)
		if n is MeshInstance3D:
			mi += 1
			var m: Mesh = n.mesh
			if m is PrimitiveMesh:
				var a: Array = (m as PrimitiveMesh).get_mesh_arrays()
				var ix = a[Mesh.ARRAY_INDEX]
				tris += (ix.size() if ix != null else a[Mesh.ARRAY_VERTEX].size()) / 3
			elif m is ArrayMesh and m.get_surface_count() > 0:
				var a2: Array = (m as ArrayMesh).surface_get_arrays(0)
				var ix2 = a2[Mesh.ARRAY_INDEX]
				tris += (ix2.size() if ix2 != null else a2[Mesh.ARRAY_VERTEX].size()) / 3
			var mat = n.material_override
			if mat and mat.next_pass: outlined += 1
		if n is StaticBody3D: bodies += 1
		if n is CollisionShape3D: shapes += 1
	print("mesh instances %d (with an outline pass %d)  triangles %d  static bodies %d  collision shapes %d" % [mi, outlined, tris, bodies, shapes])
	quit()
