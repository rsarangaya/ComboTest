extends RefCounted
# Smooth procedural meshes for characters: a tube that follows a path of points, with an elliptical cross-section per point
# (a = half-width along the side axis, b = along the other), smooth normals and rounded ends. Torsos, limbs, sneakers and hair locks
# are all tubes.

# path: points; rad: Array of Vector2 (a, b); ref: a direction the side axis leans toward
static func tube(path: PackedVector3Array, rad: Array, sides: int = 14, ref := Vector3(1, 0, 0), round_start := true, round_end := true) -> ArrayMesh:
	var n := path.size()
	var rings: Array = []                             # [centre, side, other, a, b, normal tilt]
	var frames: Array = []
	for i in n:
		var t: Vector3
		if i == 0:
			t = path[1] - path[0]
		elif i == n - 1:
			t = path[n - 1] - path[n - 2]
		else:
			t = path[i + 1] - path[i - 1]
		t = t.normalized()
		var side := ref - t * ref.dot(t)
		if side.length() < 0.05:
			side = Vector3(0, 0, 1) - t * t.z
		side = side.normalized()
		var other := t.cross(side).normalized()
		frames.append([t, side, other])
	if round_start:
		var f: Array = frames[0]
		var r: Vector2 = rad[0]
		var l := maxf(r.x, r.y)
		for k in [[1.0, 0.0, 0.0], [0.6, 0.86, -0.5], [0.85, 0.55, -0.85], [1.0, 0.0, -1.0]]:
			if k[0] == 1.0 and k[1] == 0.0 and k[2] == 0.0:
				continue
			rings.append([path[0] - f[0] * l * k[0] * 0.9, f[1], f[2], r.x * k[1], r.y * k[1], k[2], f[0]])
		rings.reverse()
	for i in n:
		var f2: Array = frames[i]
		var r2: Vector2 = rad[i]
		rings.append([path[i], f2[1], f2[2], r2.x, r2.y, 0.0, f2[0]])
	if round_end:
		var f3: Array = frames[n - 1]
		var r3: Vector2 = rad[n - 1]
		var l3 := maxf(r3.x, r3.y)
		for k in [[0.6, 0.86, 0.5], [0.85, 0.55, 0.85], [1.0, 0.0, 1.0]]:
			rings.append([path[n - 1] + f3[0] * l3 * k[0] * 0.9, f3[1], f3[2], r3.x * k[1], r3.y * k[1], k[2], f3[0]])
	var verts := PackedVector3Array()
	var norms := PackedVector3Array()
	var idx := PackedInt32Array()
	for ring in rings:
		var c: Vector3 = ring[0]
		var sd: Vector3 = ring[1]
		var ot: Vector3 = ring[2]
		var a: float = ring[3]
		var b: float = ring[4]
		var tilt: float = ring[5]
		var tt: Vector3 = ring[6]
		for j in sides:
			var ang := TAU * float(j) / float(sides)
			var cs := cos(ang)
			var sn := sin(ang)
			verts.append(c + sd * (cs * a) + ot * (sn * b))
			var nn := (sd * (cs / maxf(a, 0.002)) + ot * (sn / maxf(b, 0.002))).normalized()
			if tilt != 0.0:
				nn = (nn * (1.0 - absf(tilt)) + tt * tilt).normalized()
			norms.append(nn)
	for k in rings.size() - 1:
		for j in sides:
			var a0 := k * sides + j
			var a1 := k * sides + (j + 1) % sides
			var b0 := a0 + sides
			var b1 := a1 + sides
			idx.append_array([a0, b0, a1, a1, b0, b1])
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = verts
	arr[Mesh.ARRAY_NORMAL] = norms
	arr[Mesh.ARRAY_INDEX] = idx
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	return m

# a straight tube from a to b, radius r0 tapering to r1 (round sections)
static func limb(a: Vector3, b: Vector3, r0: float, r1: float, sides := 14) -> ArrayMesh:
	var mid := (a + b) * 0.5
	var rm := (r0 + r1) * 0.5 * 1.04                     # a slight bulge in the middle reads as muscle/cloth
	return tube(PackedVector3Array([a, mid, b]), [Vector2(r0, r0), Vector2(rm, rm), Vector2(r1, r1)], sides)

# a lock of hair: from the scalp along dir, then curling down under its own weight, tapering to a point
static func lock(start: Vector3, dir: Vector3, length: float, width: float, droop := 0.5) -> ArrayMesh:
	var d := dir.normalized()
	var pts := PackedVector3Array([start])
	var p := start
	var cur := d
	for i in 4:
		cur = (cur + Vector3(0, -droop * 0.45, 0)).normalized()
		p += cur * length * 0.25
		pts.append(p)
	var rads := [Vector2(width, width * 0.55), Vector2(width * 0.95, width * 0.5), Vector2(width * 0.75, width * 0.4), Vector2(width * 0.45, width * 0.25), Vector2(0.004, 0.003)]
	var ref := Vector3.UP if absf(d.y) < 0.8 else Vector3(1, 0, 0)
	return tube(pts, rads, 8, ref.cross(d) if absf(d.y) < 0.8 else ref, true, false)

# Catmull-Clark subdivision of a polygon cage (faces are arrays of vertex indices, any size, wound consistently).
# Returns [points, quads] after `levels` steps; open edges keep their boundary.
static func subdivide(pts: PackedVector3Array, faces: Array, levels: int) -> Array:
	var P := pts
	var F := faces
	for _l in levels:
		var nv := P.size()
		var fpts := PackedVector3Array()
		for f in F:
			var c := Vector3.ZERO
			for i in f:
				c += P[i]
			fpts.append(c / float(f.size()))
		var edges := {}                                   # "a,b" (a < b) -> [a, b, faces...]
		for fi in F.size():
			var f: Array = F[fi]
			for k in f.size():
				var a: int = f[k]
				var b: int = f[(k + 1) % f.size()]
				var key := Vector2i(mini(a, b), maxi(a, b))
				if not edges.has(key):
					edges[key] = [mini(a, b), maxi(a, b)]
				edges[key].append(fi)
		var epts := {}
		var out := P.duplicate()
		var vface := []
		var vedge := []
		var vbound := []
		vface.resize(nv)
		vedge.resize(nv)
		vbound.resize(nv)
		for i in nv:
			vface[i] = []
			vedge[i] = []
			vbound[i] = []
		for fi in F.size():
			for i in F[fi]:
				vface[i].append(fi)
		for key in edges:
			var e: Array = edges[key]
			var a: int = e[0]
			var b: int = e[1]
			var mid := (P[a] + P[b]) * 0.5
			var ep := mid
			if e.size() == 4:
				ep = (P[a] + P[b] + fpts[e[2]] + fpts[e[3]]) * 0.25
			else:
				vbound[a].append(b)
				vbound[b].append(a)
			epts[key] = out.size()
			out.append(ep)
			vedge[a].append(mid)
			vedge[b].append(mid)
		for i in nv:
			if vbound[i].size() >= 2:
				out[i] = (P[i] * 6.0 + P[vbound[i][0]] + P[vbound[i][1]]) / 8.0
			elif vface[i].size() > 0:
				var n := float(vface[i].size())
				var fa := Vector3.ZERO
				for fi in vface[i]:
					fa += fpts[fi]
				fa /= n
				var ra := Vector3.ZERO
				for m in vedge[i]:
					ra += m
				ra /= float(vedge[i].size())
				out[i] = (fa + ra * 2.0 + P[i] * (n - 3.0)) / n
		var fbase := out.size()
		out.append_array(fpts)
		var NF: Array = []
		for fi in F.size():
			var f: Array = F[fi]
			var s := f.size()
			for k in s:
				var a: int = f[k]
				var nx: int = f[(k + 1) % s]
				var pv: int = f[(k - 1 + s) % s]
				NF.append([a, epts[Vector2i(mini(a, nx), maxi(a, nx))], fbase + fi, epts[Vector2i(mini(a, pv), maxi(a, pv))]])
		P = out
		F = NF
	return [P, F]

# a mesh from polygons with smooth (area-weighted) normals
static func poly_mesh(pts: PackedVector3Array, faces: Array, flip := false) -> ArrayMesh:
	var nrm := PackedVector3Array()
	nrm.resize(pts.size())
	var idx := PackedInt32Array()
	for f in faces:
		var a: int = f[0]
		for k in range(1, f.size() - 1):
			var b: int = f[k]
			var c: int = f[k + 1]
			var n := (pts[b] - pts[a]).cross(pts[c] - pts[a])
			nrm[a] += n
			nrm[b] += n
			nrm[c] += n
			if flip:
				idx.append_array([a, c, b])
			else:
				idx.append_array([a, b, c])
	for i in nrm.size():
		nrm[i] = nrm[i].normalized() * (-1.0 if flip else 1.0)
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = pts
	arr[Mesh.ARRAY_NORMAL] = nrm
	arr[Mesh.ARRAY_INDEX] = idx
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	return m
