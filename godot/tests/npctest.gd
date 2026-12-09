extends SceneTree
var main: Node
var f := 0
func _initialize() -> void:
	main = load("res://main.tscn").instantiate()
	root.add_child(main)
func _physics_process(_dt: float) -> bool:
	f += 1
	if f % 60 == 0:
		var line := "t%d " % (f / 60)
		for n in main.get_children():
			if n.get_script() == preload("res://scripts/npc.gd"):
				line += "%s:%.1f " % [n.role.substr(0, 6), Vector2(n.velocity.x, n.velocity.z).length()]
		print(line)
	return f > 600
