extends GutTest

const TEST_SAVE_DIR: String = "user://test_saves_m1_3_world_systems"

var _notifications: Array[Dictionary] = []
var _harvest_events: Array[Dictionary] = []
var _save_tiers: Array[StringName] = []
var _save_slots: Array[String] = []


func _on_folio_notification_requested(kicker: String, body: String) -> void:
	_notifications.append({
		"kicker": kicker,
		"body": body,
	})


func _on_forage_harvested(ingredient_id: StringName, count: int) -> void:
	_harvest_events.append({
		"ingredient_id": ingredient_id,
		"count": count,
	})


func _on_save_completed(tier: StringName, slot_id: String) -> void:
	_save_tiers.append(tier)
	_save_slots.append(slot_id)


func _remove_dir_recursive(dir_path: String) -> void:
	var abs_dir: String = ProjectSettings.globalize_path(dir_path)
	var dir: DirAccess = DirAccess.open(abs_dir)
	if dir == null:
		return
	var err: Error = dir.list_dir_begin()
	if err != OK:
		return
	var entry_name: String = dir.get_next()
	while not entry_name.is_empty():
		var full: String = abs_dir.path_join(entry_name)
		if dir.current_is_dir():
			_remove_dir_recursive(full)
		else:
			var _rm_err: Error = DirAccess.remove_absolute(full)
		entry_name = dir.get_next()
	dir.list_dir_end()
	var _rm_dir_err: Error = DirAccess.remove_absolute(abs_dir)


func _load_surface(surface_file: String) -> SurfaceProfile:
	var res: Resource = load("res://data/surfaces/%s.tres" % surface_file)
	assert_true(res is SurfaceProfile, "Expected SurfaceProfile for %s" % surface_file)
	return res as SurfaceProfile


func _read_dict(source: Dictionary, key: String) -> Dictionary:
	if source.has(key):
		var raw: Variant = source[key]
		if raw is Dictionary:
			var d: Dictionary = raw
			return d
	return {}


func _read_str(source: Dictionary, key: String) -> String:
	if source.has(key):
		var raw: Variant = source[key]
		if raw is String:
			var s: String = raw
			return s
	return ""


func _read_float_arr(source: Dictionary, key: String) -> Array[float]:
	var out: Array[float] = []
	if source.has(key):
		var raw: Variant = source[key]
		if raw is Array:
			var arr: Array = raw
			for item: Variant in arr:
				if item is float:
					var f: float = item
					out.append(f)
				elif item is int:
					var i: int = item
					out.append(float(i))
	return out


func before_each() -> void:
	_notifications.clear()
	_harvest_events.clear()
	_save_tiers.clear()
	_save_slots.clear()
	_remove_dir_recursive(TEST_SAVE_DIR)
	WorldState.reset_for_test()
	SaveCoordinator.reset_for_test(TEST_SAVE_DIR)
	if not EventBus.folio_notification_requested.is_connected(_on_folio_notification_requested):
		var _c1: int = EventBus.folio_notification_requested.connect(_on_folio_notification_requested)
	if not EventBus.save_completed.is_connected(_on_save_completed):
		var _c2: int = EventBus.save_completed.connect(_on_save_completed)


func after_each() -> void:
	if EventBus.folio_notification_requested.is_connected(_on_folio_notification_requested):
		EventBus.folio_notification_requested.disconnect(_on_folio_notification_requested)
	if EventBus.save_completed.is_connected(_on_save_completed):
		EventBus.save_completed.disconnect(_on_save_completed)
	_remove_dir_recursive(TEST_SAVE_DIR)
	WorldState.reset_for_test()
	SaveCoordinator.reset_for_test()


func test_forage_node_rowan_and_bog_salt_harvest_idempotency_and_visuals() -> void:
	var rowan_node: ForageNode = ForageNode.new()
	rowan_node.ingredient_id = &"ing_rowan_bark"
	rowan_node.display_name = "Rowan Bark"
	rowan_node.yield_count = 2
	rowan_node.interact_radius_m = 2.8
	rowan_node.position = Vector3(10.0, 1.0, -4.0)

	var rowan_visual: MeshInstance3D = MeshInstance3D.new()
	rowan_visual.name = "HarvestVisual"
	rowan_node.add_child(rowan_visual)
	add_child_autofree(rowan_node)

	var _h1: int = rowan_node.harvested.connect(_on_forage_harvested)

	assert_true(rowan_node.can_harvest(), "Fresh Rowan node must be harvestable")
	assert_true(rowan_visual.visible, "HarvestVisual must start visible")
	assert_true(rowan_node.is_player_in_range(Vector3(11.5, 1.0, -4.0)), "Player within 2.8 m must be in range")
	assert_false(rowan_node.is_player_in_range(Vector3(13.5, 1.0, -4.0)), "Player beyond 2.8 m must be out of range")

	# First harvest succeeds
	assert_true(rowan_node.harvest(), "First Rowan harvest must succeed")
	assert_true(rowan_node.is_harvested, "Rowan node must mark is_harvested = true")
	assert_false(rowan_node.can_harvest(), "Harvested node must report can_harvest() == false")
	assert_false(rowan_visual.visible, "HarvestVisual must hide immediately on harvest")
	assert_eq(WorldState.get_item_count(&"ing_rowan_bark"), 2, "WorldState must receive expected Rowan yield")
	assert_eq(_notifications.size(), 1, "Must emit one Satchel Updated notification")
	assert_eq(_read_str(_notifications[0], "kicker"), "Satchel Updated", "Notification kicker must be Satchel Updated")
	assert_true(_read_str(_notifications[0], "body").contains("Rowan Bark (+2)"), "Notification body must describe gathered item and count")
	assert_eq(_harvest_events.size(), 1, "ForageNode.harvested signal must fire once")

	# Second harvest is idempotent (rejected)
	assert_false(rowan_node.harvest(), "Second Rowan harvest() must return false")
	assert_eq(WorldState.get_item_count(&"ing_rowan_bark"), 2, "Idempotent guard must prevent double inventory credit")
	assert_eq(_notifications.size(), 1, "Idempotent guard must prevent duplicate notifications")

	# Bog-Salt cluster harvest
	var salt_node: ForageNode = ForageNode.new()
	salt_node.ingredient_id = &"ing_bog_salt"
	salt_node.display_name = "Bog-Salt"
	salt_node.yield_count = 3
	salt_node.position = Vector3(-6.0, 0.2, 8.0)

	var salt_visual: Node3D = Node3D.new()
	salt_visual.name = "HarvestVisual"
	salt_node.add_child(salt_visual)
	add_child_autofree(salt_node)

	assert_true(salt_node.harvest(), "Bog-Salt harvest must succeed")
	assert_false(salt_visual.visible, "Bog-Salt HarvestVisual must hide on harvest")
	assert_eq(WorldState.get_item_count(&"ing_bog_salt"), 3, "WorldState must receive Bog-Salt yield")
	assert_eq(_notifications.size(), 2, "Second distinct forage node must emit its own notification")
	assert_true(_read_str(_notifications[1], "body").contains("Bog-Salt (+3)"), "Bog-Salt body must include item name and count")


func test_forage_node_optional_respawn_timer() -> void:
	var node: ForageNode = ForageNode.new()
	node.ingredient_id = &"ing_bog_salt"
	node.display_name = "Bog-Salt"
	node.yield_count = 1
	node.respawn_delay_sec = 5.0

	var visual: Node3D = Node3D.new()
	visual.name = "HarvestVisual"
	node.add_child(visual)
	add_child_autofree(node)

	assert_true(node.harvest(), "Initial harvest must succeed")
	assert_false(visual.visible, "Visual must be hidden while awaiting respawn")

	node.step_respawn(3.0)
	assert_true(node.is_harvested, "Node must remain harvested before respawn_delay_sec elapses")
	assert_false(node.can_harvest(), "Node must remain non-harvestable before respawn completes")

	node.step_respawn(2.1)
	assert_false(node.is_harvested, "Node must reset is_harvested once respawn_delay_sec elapses")
	assert_true(node.can_harvest(), "Respawned node must be harvestable again")
	assert_true(visual.visible, "HarvestVisual must become visible again upon respawn")
	assert_true(node.harvest(), "Second harvest after respawn must succeed")
	assert_eq(WorldState.get_item_count(&"ing_bog_salt"), 2, "Harvesting after respawn must increment inventory")


func test_breadcrumb_driver_interval_gating_unsafe_rejection_retry_and_slot_rotation() -> void:
	var driver: BreadcrumbAutosaveDriver = BreadcrumbAutosaveDriver.new()
	# Attempt to configure below MIN_INTERVAL_SEC -> driver must clamp to 90.0 s
	driver.save_interval_sec = 45.0
	add_child_autofree(driver)

	var dry_basalt: SurfaceProfile = _load_surface("dry_basalt")
	var sheep_trail: SurfaceProfile = _load_surface("sheep_trail")
	var wet_peat: SurfaceProfile = _load_surface("wet_peat")
	var mire_margin: SurfaceProfile = _load_surface("mire_margin")
	var loose_scree: SurfaceProfile = _load_surface("loose_scree")

	# 1. Interval gating: < 90.0 s on DRY_BASALT must NOT write
	assert_false(
		driver.step_driver(89.5, true, dry_basalt, 2.0, false, false, Vector3(1.0, 0.0, 1.0), 0.2),
		"Elapsed < 90.0 s must not trigger a breadcrumb write"
	)
	assert_eq(driver.writes_attempted, 0, "No write attempt before effective interval")
	assert_eq(driver.writes_succeeded, 0, "No write success before effective interval")

	# 2. Cross 90.0 s on unsafe surfaces/states -> rejected without losing readiness
	assert_false(
		driver.step_driver(1.0, true, wet_peat, 2.0, false, false, Vector3(2.0, 0.0, 2.0), 0.3),
		"WET_PEAT must be rejected for breadcrumb saves"
	)
	assert_eq(driver.writes_attempted, 1, "WET_PEAT check must count as attempted")
	assert_eq(driver.writes_succeeded, 0, "WET_PEAT must not succeed")
	assert_almost_eq(driver.elapsed_sec, 90.0, 0.001, "Rejected write must retain readiness at effective interval")

	assert_false(
		driver.step_driver(0.016, true, mire_margin, 2.0, false, false, Vector3(2.5, 0.0, 2.5), 0.3),
		"MIRE_MARGIN must be rejected"
	)
	assert_false(
		driver.step_driver(0.016, true, loose_scree, 2.0, false, false, Vector3(3.0, 0.0, 3.0), 0.3),
		"LOOSE_SCREE must be rejected"
	)
	assert_false(
		driver.step_driver(0.016, true, dry_basalt, 15.5, false, false, Vector3(3.5, 0.0, 3.5), 0.3),
		"Slope > 15 deg on DRY_BASALT must be rejected"
	)
	assert_false(
		driver.step_driver(0.016, true, dry_basalt, 4.0, true, false, Vector3(4.0, 0.0, 4.0), 0.3),
		"Active hazard must be rejected"
	)
	assert_false(
		driver.step_driver(0.016, false, dry_basalt, 4.0, false, false, Vector3(4.5, 1.0, 4.5), 0.3),
		"Airborne state must be rejected"
	)
	assert_false(
		driver.step_driver(0.016, true, dry_basalt, 4.0, false, true, Vector3(5.0, -0.5, 5.0), 0.3),
		"Submerged state must be rejected"
	)
	assert_eq(driver.writes_attempted, 7, "All 7 unsafe checks must have retried immediately while ready")
	assert_eq(driver.writes_succeeded, 0, "Zero unsafe checks may write a breadcrumb")
	assert_eq(SaveCoordinator.get_next_breadcrumb_slot(), 0, "Next slot must remain 0 after rejections")

	# 3. Step onto DRY_BASALT -> immediately writes breadcrumb_0 on tiny frame delta
	assert_true(
		driver.step_driver(0.016, true, dry_basalt, 5.0, false, false, Vector3(10.0, 2.0, -3.0), 1.1),
		"Returning to flat DRY_BASALT while ready must write breadcrumb_0 immediately"
	)
	assert_eq(driver.writes_succeeded, 1, "First safe write must increment writes_succeeded")
	assert_almost_eq(driver.elapsed_sec, 0.0, 0.001, "Successful write must reset elapsed_sec to 0.0")
	assert_eq(SaveCoordinator.get_next_breadcrumb_slot(), 1, "Slot ring must advance 0 -> 1")

	# 4. Rotate through breadcrumb_1 (SHEEP_TRAIL), breadcrumb_2 (DRY_BASALT), and wrap back to breadcrumb_0
	assert_true(
		driver.step_driver(90.0, true, sheep_trail, 8.0, false, false, Vector3(20.0, 3.0, -6.0), 2.2),
		"SHEEP_TRAIL after 90 s must write breadcrumb_1"
	)
	assert_eq(SaveCoordinator.get_next_breadcrumb_slot(), 2, "Slot ring must advance 1 -> 2")

	assert_true(
		driver.step_driver(95.0, true, dry_basalt, 14.9, false, false, Vector3(30.0, 4.0, -9.0), 0.5),
		"DRY_BASALT at 14.9 deg after >= 90 s must write breadcrumb_2"
	)
	assert_eq(SaveCoordinator.get_next_breadcrumb_slot(), 0, "Slot ring must wrap 2 -> 0")

	assert_true(
		driver.step_driver(92.0, true, sheep_trail, 1.0, false, false, Vector3(40.0, 5.0, -12.0), -0.7),
		"Fourth safe write must overwrite breadcrumb_0"
	)
	assert_eq(SaveCoordinator.get_next_breadcrumb_slot(), 1, "Slot ring after wrap write must advance 0 -> 1")
	assert_eq(_save_slots.size(), 4, "Exactly 4 save_completed events must fire")
	assert_eq(_save_slots[0], "breadcrumb_0", "Slot 0 emitted first")
	assert_eq(_save_slots[1], "breadcrumb_1", "Slot 1 emitted second")
	assert_eq(_save_slots[2], "breadcrumb_2", "Slot 2 emitted third")
	assert_eq(_save_slots[3], "breadcrumb_0", "Slot 0 emitted fourth after wrap")

	# Verify persisted JSON in slot 0 reflects the wrapped fourth write
	var loaded_slot0: Dictionary = SaveCoordinator.load_breadcrumb(0)
	assert_false(loaded_slot0.is_empty(), "breadcrumb_0.json must exist and parse cleanly")
	var transform_dict: Dictionary = _read_dict(loaded_slot0, "player_transform")
	var pos_arr: Array[float] = _read_float_arr(transform_dict, "pos")
	assert_eq(pos_arr.size(), 3, "Saved pos must have 3 coordinates")
	assert_almost_eq(pos_arr[0], 40.0, 0.001, "Wrapped breadcrumb_0 X must match latest safe write")
	assert_almost_eq(pos_arr[1], 5.0, 0.001, "Wrapped breadcrumb_0 Y must match latest safe write")
	assert_almost_eq(pos_arr[2], -12.0, 0.001, "Wrapped breadcrumb_0 Z must match latest safe write")
