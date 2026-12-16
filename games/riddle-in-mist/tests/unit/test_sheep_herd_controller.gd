extends GutTest

var _herd: SheepHerdController = null
var _bleats: int = 0


func before_each() -> void:
	_bleats = 0
	_herd = SheepHerdController.new()
	add_child_autofree(_herd)
	var _e: int = _herd.sheep_bleated.connect(_on_bleat)


func _on_bleat(_idx: int, _pos: Vector3) -> void:
	_bleats += 1


func test_spawns_five_to_seven() -> void:
	var n: int = _herd.get_sheep_count()
	assert_true(n >= 5 and n <= 7)
	assert_eq(_herd.get_sheep_positions().size(), n)
	assert_not_null(_herd.get_sheep_root(0).get_node_or_null("HeadPivot"))


func test_disconnects_on_exit_tree() -> void:
	var h: SheepHerdController = SheepHerdController.new()
	add_child(h)
	assert_true(EventBus.myth_state_changed.is_connected(h._on_myth_state_changed))
	var cb: Callable = h._on_myth_state_changed
	remove_child(h)
	assert_false(EventBus.myth_state_changed.is_connected(cb))
	h.free()


func test_soft_yield_and_bleat_cooldown() -> void:
	var p0: Vector3 = _herd.get_sheep_positions()[0]
	var player: Vector3 = p0 + Vector3(-1.2, 0.0, 0.0)
	var d0: float = Vector2(p0.x - player.x, p0.z - player.z).length()
	_herd.step_herd(0.1, player, true)
	var p1: Vector3 = _herd.get_sheep_positions()[0]
	var d1: float = Vector2(p1.x - player.x, p1.z - player.z).length()
	assert_gt(d1, d0)
	assert_eq(_bleats, 1)
	for _k: int in range(20):
		_herd.step_herd(0.1, _herd.get_sheep_positions()[0] + Vector3(-1.0, 0.0, 0.0), true)
	assert_eq(_bleats, 1, "no bleat spam inside 4s")
	for _k: int in range(30):
		_herd.step_herd(0.1, _herd.get_sheep_positions()[0] + Vector3(-1.0, 0.0, 0.0), true)
	assert_gte(_bleats, 2)


func test_white_stone_clamp() -> void:
	_herd.set_glen_resolved(false)
	for _k: int in range(100):
		var xs: Array[Vector3] = _herd.get_sheep_positions()
		var maxx: float = 0.0
		for v: Vector3 in xs:
			maxx = maxf(maxx, v.x)
		_herd.step_herd(0.1, Vector3(minf(maxx, 41.5), 3.2, 11.5), true)
		for v: Vector3 in _herd.get_sheep_positions():
			assert_lte(v.x, 42.8)


func test_resolved_migration() -> void:
	EventBus.myth_state_changed.emit(
		&"kelpie_loch_mor", MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING, MythEncounterFSM.STATE_RESOLVED_GLEN)
	assert_true(_herd.is_glen_resolved)
	for _k: int in range(1500):
		_herd.step_herd(0.1, Vector3.ZERO, false)
	var past: int = 0
	for v: Vector3 in _herd.get_sheep_positions():
		assert_lte(v.x, 64.0)
		if v.x > 48.0:
			past += 1
	assert_gt(past, 0)
