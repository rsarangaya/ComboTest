extends SceneTree
# Builds every ZzFX sound and prints its length and peak, to catch silent or broken definitions.
func _initialize() -> void:
	var Z = load("res://scripts/zzfx.gd")
	var S = load("res://scripts/sfx.gd")
	var t0 := Time.get_ticks_msec()
	for n in S.SOUNDS:
		var b: PackedFloat32Array = Z.samples(S.SOUNDS[n])
		var peak := 0.0
		for v in b:
			peak = maxf(peak, absf(v))
		print("%-7s %5d samples (%.2f s)  peak %.2f" % [n, b.size(), float(b.size()) / Z.SAMPLE_RATE, peak])
	print("built in %d ms" % (Time.get_ticks_msec() - t0))
	quit()
