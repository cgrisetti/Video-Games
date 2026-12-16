extends GutTest

const TEST_SAVE_DIR: String = "user://test_saves_m1_1"

var _save_tiers: Array[StringName] = []
var _save_slots: Array[String] = []
var _recovery_domains: Array[StringName] = []
var _recovery_cairns: Array[StringName] = []
var _recovery_clues: Array[StringName] = []


func _on_save_completed(tier: StringName, slot_id: String) -> void:
	_save_tiers.append(tier)
	_save_slots.append(slot_id)


func _on_threshold_recovery_executed(domain_id: StringName, cairn_id: StringName, failure_clue_id: StringName) -> void:
	_recovery_domains.append(domain_id)
	_recovery_cairns.append(cairn_id)
	_recovery_clues.append(failure_clue_id)


func _read_str(dict: Dictionary, key: String) -> String:
	if dict.has(key):
		var v: Variant = dict[key]
		if v is String:
			var s: String = v
			return s
	return ""


func _read_sn(dict: Dictionary, key: String) -> StringName:
	if dict.has(key):
		var v: Variant = dict[key]
		if v is StringName:
			var sn: StringName = v
			return sn
	return &""


func _read_bool(dict: Dictionary, key: String) -> bool:
	if dict.has(key):
		var v: Variant = dict[key]
		if v is bool:
			var b: bool = v
			return b
	return false


func _read_int(dict: Dictionary, key: Variant) -> int:
	if dict.has(key):
		var v: Variant = dict[key]
		if v is int:
			var iv: int = v
			return iv
		if v is float:
			var fv: float = v
			return int(roundf(fv))
	return 0


func _read_dict(dict: Dictionary, key: String) -> Dictionary:
	if dict.has(key):
		var v: Variant = dict[key]
		if v is Dictionary:
			var d: Dictionary = v
			return d
	return {}


func _remove_dir_recursive(dir_path: String) -> void:
	var abs_dir: String = ProjectSettings.globalize_path(dir_path)
	var dir: DirAccess = DirAccess.open(abs_dir)
	if dir == null:
		return
	var err: Error = dir.list_dir_begin()
	if err != OK:
		return
	var name: String = dir.get_next()
	while not name.is_empty():
		var full: String = abs_dir.path_join(name)
		if dir.current_is_dir():
			_remove_dir_recursive(full)
		else:
			var _rm_err: Error = DirAccess.remove_absolute(full)
		name = dir.get_next()
	dir.list_dir_end()
	var _rm_dir_err: Error = DirAccess.remove_absolute(abs_dir)


func before_each() -> void:
	_save_tiers.clear()
	_save_slots.clear()
	_recovery_domains.clear()
	_recovery_cairns.clear()
	_recovery_clues.clear()
	_remove_dir_recursive(TEST_SAVE_DIR)
	WorldState.reset_for_test()
	SaveCoordinator.reset_for_test(TEST_SAVE_DIR)
	if not EventBus.save_completed.is_connected(_on_save_completed):
		var _e1: int = EventBus.save_completed.connect(_on_save_completed)
	if not EventBus.threshold_recovery_executed.is_connected(_on_threshold_recovery_executed):
		var _e2: int = EventBus.threshold_recovery_executed.connect(_on_threshold_recovery_executed)


func after_each() -> void:
	if EventBus.save_completed.is_connected(_on_save_completed):
		EventBus.save_completed.disconnect(_on_save_completed)
	if EventBus.threshold_recovery_executed.is_connected(_on_threshold_recovery_executed):
		EventBus.threshold_recovery_executed.disconnect(_on_threshold_recovery_executed)
	_remove_dir_recursive(TEST_SAVE_DIR)
	WorldState.reset_for_test()
	SaveCoordinator.reset_for_test()


func _load_surface(name: String) -> SurfaceProfile:
	var res: Resource = load("res://data/surfaces/%s.tres" % name)
	assert_true(res is SurfaceProfile, "Expected SurfaceProfile for %s" % name)
	return res as SurfaceProfile


func test_manual_milestone_threshold_round_trip_and_schema_version_validation() -> void:
	# Populate rich M1 WorldState progression
	var _set_diff: bool = WorldState.set_difficulty_by_preset_id(&"mythic")
	WorldState.active_domain_id = &"loch_mor"
	var _c1: bool = WorldState.log_clue(&"clue_sheep_line")
	var _c2: bool = WorldState.log_clue(&"clue_star_water")
	var _m1: bool = WorldState.unlock_motif(&"motif_loch_mor_calling")
	var _m2: bool = WorldState.unlock_motif(&"motif_loch_mor_unbinding")
	var _r1: bool = WorldState.unlock_recipe(&"recipe_rowan_ash_cord")
	var _rm1: bool = WorldState.mark_recipe_mastered(&"recipe_rowan_ash_cord")
	var _i1: int = WorldState.add_item(&"rowan_ash_waxed_cord", 1)
	var _i2: int = WorldState.add_item(&"ing_rowan_bark", 3)
	WorldState.set_belt_tool(&"rowan_ash_waxed_cord")
	WorldState.set_bookmarked_clue(&"clue_star_water")
	WorldState.set_active_song(&"motif_loch_mor_unbinding")
	WorldState.mark_domain_resolved(&"loch_mor", true)
	WorldState.set_active_cairn(&"loch_mor", &"cairn_loch_mor_south")
	WorldState.vitality_hits = 2
	WorldState.is_chilled_soaked = true

	var saved_pos: Vector3 = Vector3(12.5, 4.25, -31.75)
	var saved_yaw: float = 1.57
	assert_true(SaveCoordinator.save_manual("slot_1", saved_pos, saved_yaw, false))
	assert_true(FileAccess.file_exists(SaveCoordinator.get_manual_save_path("slot_1")))
	assert_eq(_save_tiers.size(), 1)
	assert_eq(_save_tiers[0], &"manual")
	assert_eq(_save_slots[0], "slot_1")

	# Also test Tier 2 Milestone save
	assert_true(SaveCoordinator.save_milestone("loch_mor_resolved", Vector3(1.0, 2.0, 3.0), 0.5))
	assert_true(FileAccess.file_exists(SaveCoordinator.get_milestone_save_path("loch_mor_resolved")))
	assert_eq(_save_tiers.size(), 2)
	assert_eq(_save_tiers[1], &"milestone")
	assert_eq(_save_slots[1], "loch_mor_resolved")

	# Wipe WorldState cleanly and load manual slot back
	WorldState.reset_for_test()
	assert_eq(WorldState.logged_clue_ids.size(), 0)
	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 0)
	assert_false(WorldState.is_domain_resolved(&"loch_mor"))

	var loaded: Dictionary = SaveCoordinator.load_manual("slot_1")
	assert_false(loaded.is_empty(), "Manual save must reload cleanly")
	assert_eq(_read_int(loaded, "schema_version"), SaveCoordinator.SCHEMA_VERSION)
	assert_eq(_read_str(loaded, "save_tier"), "manual")

	assert_eq(WorldState.difficulty_config.preset_id, &"mythic")
	assert_eq(WorldState.active_domain_id, &"loch_mor")
	assert_almost_eq(WorldState.player_position.x, saved_pos.x, 0.001)
	assert_almost_eq(WorldState.player_position.y, saved_pos.y, 0.001)
	assert_almost_eq(WorldState.player_position.z, saved_pos.z, 0.001)
	assert_almost_eq(WorldState.player_yaw_rad, saved_yaw, 0.001)
	assert_eq(WorldState.vitality_hits, 2)
	assert_true(WorldState.is_chilled_soaked)
	assert_eq(WorldState.equipped_belt_item_id, &"rowan_ash_waxed_cord")
	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 1)
	assert_eq(WorldState.get_item_count(&"ing_rowan_bark"), 3)
	assert_true(WorldState.has_clue(&"clue_sheep_line"))
	assert_true(WorldState.has_clue(&"clue_star_water"))
	assert_true(WorldState.has_motif(&"motif_loch_mor_calling"))
	assert_true(WorldState.has_motif(&"motif_loch_mor_unbinding"))
	assert_true(WorldState.has_recipe(&"recipe_rowan_ash_cord"))
	assert_true(WorldState.is_recipe_mastered(&"recipe_rowan_ash_cord"))
	assert_eq(WorldState.bookmarked_clue_id, &"clue_star_water")
	assert_eq(WorldState.active_song_id, &"motif_loch_mor_unbinding")
	assert_true(WorldState.is_domain_resolved(&"loch_mor"))
	assert_eq(WorldState.get_active_cairn(&"loch_mor"), &"cairn_loch_mor_south")

	# Verify Milestone save also reloads cleanly
	WorldState.reset_for_test()
	var loaded_ms: Dictionary = SaveCoordinator.load_milestone("loch_mor_resolved")
	assert_false(loaded_ms.is_empty(), "Milestone save must reload cleanly")
	assert_eq(_read_str(loaded_ms, "save_tier"), "milestone")
	assert_almost_eq(WorldState.player_position.x, 1.0, 0.001)
	assert_almost_eq(WorldState.player_yaw_rad, 0.5, 0.001)
	assert_true(WorldState.is_domain_resolved(&"loch_mor"))

	# Reject mismatched or invalid schema_version without mutating WorldState
	var bad_version_dict: Dictionary = SaveCoordinator.serialize_state_to_dict(&"manual")
	bad_version_dict["schema_version"] = 999
	bad_version_dict["active_domain_id"] = "corrupted_domain"
	assert_false(SaveCoordinator.apply_state_dict(bad_version_dict), "Mismatched schema_version must be rejected")
	assert_eq(WorldState.active_domain_id, &"loch_mor", "Rejected load must not mutate WorldState")

	var missing_version_dict: Dictionary = SaveCoordinator.serialize_state_to_dict(&"manual")
	var _erased_v: bool = missing_version_dict.erase("schema_version")
	assert_false(SaveCoordinator.apply_state_dict(missing_version_dict), "Missing schema_version must be rejected")

	var string_version_dict: Dictionary = SaveCoordinator.serialize_state_to_dict(&"manual")
	string_version_dict["schema_version"] = "1"
	assert_false(SaveCoordinator.apply_state_dict(string_version_dict), "Non-numeric schema_version must be rejected")

	# Also verify mismatched schema_version file on disk returns empty dict safely
	var bad_file_path: String = SaveCoordinator.get_manual_save_path("corrupt_slot")
	var bad_file: FileAccess = FileAccess.open(bad_file_path, FileAccess.WRITE)
	assert_not_null(bad_file)
	bad_file.store_string("{\"schema_version\": 2, \"active_domain_id\": \"bogus\"}")
	bad_file.close()
	var bad_loaded: Dictionary = SaveCoordinator.load_manual("corrupt_slot")
	assert_true(bad_loaded.is_empty(), "Loading mismatched schema_version from disk must fail cleanly")
	assert_eq(WorldState.active_domain_id, &"loch_mor")


func test_manual_save_rejects_when_locked() -> void:
	var result: bool = SaveCoordinator.save_manual("locked_slot", Vector3.ZERO, 0.0, true)
	assert_false(result, "Manual save must reject writes during active death/transition lock")
	assert_false(FileAccess.file_exists(SaveCoordinator.get_manual_save_path("locked_slot")))
	assert_eq(_save_tiers.size(), 0)


func test_breadcrumb_guard_rules_and_three_slot_ring_rotation() -> void:
	var dry_basalt: SurfaceProfile = _load_surface("dry_basalt")
	var heather_moor: SurfaceProfile = _load_surface("heather_moor")
	var sheep_trail: SurfaceProfile = _load_surface("sheep_trail")
	var wet_peat: SurfaceProfile = _load_surface("wet_peat")
	var loose_scree: SurfaceProfile = _load_surface("loose_scree")
	var mire_margin: SurfaceProfile = _load_surface("mire_margin")
	var surge_flooded: SurfaceProfile = _load_surface("surge_flooded")
	var lethal_tarn: SurfaceProfile = _load_surface("lethal_bog_tarn")

	# Reject unsafe surfaces
	assert_false(SaveCoordinator.can_write_breadcrumb(true, wet_peat, 0.0, false, false), "Must reject WET_PEAT")
	assert_false(SaveCoordinator.can_write_breadcrumb(true, loose_scree, 0.0, false, false), "Must reject LOOSE_SCREE")
	assert_false(SaveCoordinator.can_write_breadcrumb(true, mire_margin, 0.0, false, false), "Must reject MIRE_MARGIN")
	assert_false(SaveCoordinator.can_write_breadcrumb(true, surge_flooded, 0.0, false, false), "Must reject SURGE_FLOODED")
	assert_false(SaveCoordinator.can_write_breadcrumb(true, lethal_tarn, 0.0, false, false), "Must reject LETHAL_BOG_TARN")
	assert_false(SaveCoordinator.can_write_breadcrumb(true, null, 0.0, false, false), "Must reject null profile")

	# Reject slope > 15 deg, airborne, submerged, or active hazard even on DRY_BASALT
	assert_false(SaveCoordinator.can_write_breadcrumb(true, dry_basalt, 16.0, false, false), "Must reject slope > 15 deg")
	assert_false(SaveCoordinator.can_write_breadcrumb(false, dry_basalt, 0.0, false, false), "Must reject airborne")
	assert_false(SaveCoordinator.can_write_breadcrumb(true, dry_basalt, 0.0, false, true), "Must reject submerged")
	assert_false(SaveCoordinator.can_write_breadcrumb(true, dry_basalt, 0.0, true, false), "Must reject active hazard")

	# Accept valid dry surfaces at <= 15 deg
	assert_true(SaveCoordinator.can_write_breadcrumb(true, dry_basalt, 15.0, false, false))
	assert_true(SaveCoordinator.can_write_breadcrumb(true, heather_moor, 8.5, false, false))
	assert_true(SaveCoordinator.can_write_breadcrumb(true, sheep_trail, 0.0, false, false))

	# Rejected try_write_breadcrumb must not advance slot or write file
	assert_false(SaveCoordinator.try_write_breadcrumb(Vector3(99, 0, 0), 0.0, true, wet_peat, 0.0, false, false))
	assert_eq(SaveCoordinator.get_next_breadcrumb_slot(), 0)
	assert_false(FileAccess.file_exists(SaveCoordinator.get_breadcrumb_save_path(0)))

	# Rotate cleanly 0 -> 1 -> 2 -> 0
	assert_true(SaveCoordinator.try_write_breadcrumb(Vector3(10.0, 1.0, 0.0), 0.1, true, dry_basalt, 2.0, false, false))
	assert_eq(SaveCoordinator.get_next_breadcrumb_slot(), 1)
	assert_true(SaveCoordinator.try_write_breadcrumb(Vector3(20.0, 2.0, 0.0), 0.2, true, heather_moor, 10.0, false, false))
	assert_eq(SaveCoordinator.get_next_breadcrumb_slot(), 2)
	assert_true(SaveCoordinator.try_write_breadcrumb(Vector3(30.0, 3.0, 0.0), 0.3, true, sheep_trail, 15.0, false, false))
	assert_eq(SaveCoordinator.get_next_breadcrumb_slot(), 0)

	# 4th write wraps cleanly back into breadcrumb_0.json
	assert_true(SaveCoordinator.try_write_breadcrumb(Vector3(40.0, 4.0, 0.0), 0.4, true, dry_basalt, 0.0, false, false))
	assert_eq(SaveCoordinator.get_next_breadcrumb_slot(), 1)

	# Verify slot contents
	var b0: Dictionary = SaveCoordinator.load_breadcrumb(0)
	assert_false(b0.is_empty())
	assert_almost_eq(WorldState.player_position.x, 40.0, 0.001, "4th breadcrumb must overwrite slot 0")

	var b1: Dictionary = SaveCoordinator.load_breadcrumb(1)
	assert_false(b1.is_empty())
	assert_almost_eq(WorldState.player_position.x, 20.0, 0.001, "Slot 1 must preserve 2nd breadcrumb")

	var b2: Dictionary = SaveCoordinator.load_breadcrumb(2)
	assert_false(b2.is_empty())
	assert_almost_eq(WorldState.player_position.x, 30.0, 0.001, "Slot 2 must preserve 3rd breadcrumb")


func test_three_scope_transactional_threshold_recovery_and_no_double_refund() -> void:
	# Stamp threshold cairn for Loch Mor
	assert_true(SaveCoordinator.stamp_threshold_cairn(&"loch_mor", &"cairn_loch_mor_south"))
	assert_true(FileAccess.file_exists(SaveCoordinator.get_threshold_save_path()))

	# Acquire knowledge, recipe mastery, and crafted belt tool
	var _c1: bool = WorldState.log_clue(&"clue_star_water")
	var _m1: bool = WorldState.unlock_motif(&"motif_loch_mor_calling")
	var _r1: bool = WorldState.unlock_recipe(&"recipe_rowan_ash_cord")
	var _rm1: bool = WorldState.mark_recipe_mastered(&"recipe_rowan_ash_cord")
	var _i1: int = WorldState.add_item(&"rowan_ash_waxed_cord", 1)
	var _i2: int = WorldState.add_item(&"ing_rowan_bark", 2)
	WorldState.set_belt_tool(&"rowan_ash_waxed_cord")
	WorldState.vitality_hits = 0
	WorldState.is_chilled_soaked = false

	# Spend rowan_ash_waxed_cord during Loch Mor encounter
	assert_true(WorldState.consume_item(&"rowan_ash_waxed_cord", 1))
	WorldState.record_spent_rite_item(&"loch_mor", &"rowan_ash_waxed_cord", 1)
	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 0)

	# Execute 3-scope transactional Threshold Recovery
	var summary: Dictionary = SaveCoordinator.execute_threshold_recovery(&"loch_mor", &"clue_pulled_under")
	assert_eq(_read_sn(summary, "domain_id"), &"loch_mor")
	assert_eq(_read_sn(summary, "cairn_id"), &"cairn_loch_mor_south")
	assert_eq(_read_sn(summary, "failure_clue_id"), &"clue_pulled_under")
	assert_true(_read_bool(summary, "failure_clue_newly_logged"))
	assert_true(_read_bool(summary, "is_chilled_soaked"))
	assert_true(_read_bool(summary, "persisted"))

	# Scope 1: PlayerKnowledge strictly monotonic (failure clue added + all prior knowledge kept)
	assert_true(WorldState.has_clue(&"clue_pulled_under"), "Failure clue must be logged monotonically")
	assert_true(WorldState.has_clue(&"clue_star_water"), "Prior clues must never roll back")
	assert_true(WorldState.has_motif(&"motif_loch_mor_calling"), "Unlocked motifs must never roll back")
	assert_true(WorldState.has_recipe(&"recipe_rowan_ash_cord"), "Unlocked recipes must never roll back")
	assert_true(WorldState.is_recipe_mastered(&"recipe_rowan_ash_cord"), "Recipe mastery must never roll back")

	# Scope 2: RiteInventoryDelta atomically refunded
	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 1, "Spent rite item must be atomically refunded")
	assert_eq(WorldState.get_item_count(&"ing_rowan_bark"), 2, "Unspent items must remain unchanged")
	var refunded_map: Dictionary = _read_dict(summary, "refunded_items")
	assert_eq(_read_int(refunded_map, &"rowan_ash_waxed_cord"), 1)

	# Scope 3: Chilled/Soaked set, vitality restored, threshold_active.json persisted, signal emitted
	assert_true(WorldState.is_chilled_soaked, "Threshold Recovery must set is_chilled_soaked = true")
	assert_eq(WorldState.vitality_hits, WorldState.difficulty_config.max_vitality_hits)
	assert_eq(_recovery_domains.size(), 1)
	assert_eq(_recovery_domains[0], &"loch_mor")
	assert_eq(_recovery_cairns[0], &"cairn_loch_mor_south")
	assert_eq(_recovery_clues[0], &"clue_pulled_under")

	# Double-recovery guard: executing again must NEVER duplicate refunded items
	var second_summary: Dictionary = SaveCoordinator.execute_threshold_recovery(&"loch_mor", &"clue_pulled_under")
	assert_false(_read_bool(second_summary, "failure_clue_newly_logged"))
	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 1, "Double recovery must never duplicate items")
	var second_refund: Dictionary = _read_dict(second_summary, "refunded_items")
	assert_true(second_refund.is_empty(), "Second recovery must have empty refunded_items")

	# Reload persisted threshold_active.json after wiping WorldState and verify monotonic knowledge & refunded inventory survived
	WorldState.reset_for_test()
	var reloaded: Dictionary = SaveCoordinator.load_threshold_snapshot()
	assert_false(reloaded.is_empty(), "threshold_active.json must reload cleanly")
	assert_true(WorldState.has_clue(&"clue_pulled_under"))
	assert_true(WorldState.has_clue(&"clue_star_water"))
	assert_true(WorldState.is_recipe_mastered(&"recipe_rowan_ash_cord"))
	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 1)
	assert_true(WorldState.is_chilled_soaked)
	assert_eq(WorldState.get_active_cairn(&"loch_mor"), &"cairn_loch_mor_south")



func test_pinned_song_ids_round_trip_v1_fallback_and_cap() -> void:
	var _m1: bool = WorldState.unlock_motif(&"motif_loch_mor_calling")
	var _m2: bool = WorldState.unlock_motif(&"motif_loch_mor_unbinding")
	assert_true(WorldState.pin_song(&"motif_m3_gale"))
	WorldState.set_active_song(&"motif_loch_mor_unbinding")
	var expected_pins: Array[StringName] = [&"motif_loch_mor_calling", &"motif_loch_mor_unbinding", &"motif_m3_gale"]
	assert_eq(WorldState.get_pinned_songs(), expected_pins)

	# 1. Manual save -> reset -> load round-trip
	assert_true(SaveCoordinator.save_manual("pins", Vector3.ZERO, 0.0, false))
	WorldState.reset_for_test()
	assert_eq(WorldState.get_pinned_songs().size(), 0)
	var loaded: Dictionary = SaveCoordinator.load_manual("pins")
	assert_false(loaded.is_empty())
	var knowledge: Dictionary = _read_dict(loaded, "player_knowledge")
	assert_true(knowledge.has("pinned_song_ids"), "pinned_song_ids must persist under player_knowledge")
	assert_eq(WorldState.get_pinned_songs(), expected_pins, "Pinned Active Songs must round-trip in order")
	assert_eq(WorldState.active_song_id, &"motif_loch_mor_unbinding")

	# 2. Older v1 save lacking pinned_song_ids falls back to unlocked motifs (capped at 4)
	var v1_dict: Dictionary = SaveCoordinator.serialize_state_to_dict(&"manual")
	var v1_knowledge: Dictionary = _read_dict(v1_dict, "player_knowledge")
	var _erased: bool = v1_knowledge.erase("pinned_song_ids")
	v1_knowledge["active_song_id"] = ""
	WorldState.reset_for_test()
	assert_true(SaveCoordinator.apply_state_dict(v1_dict), "v1 save without pinned_song_ids must still load")
	assert_eq(
		WorldState.get_pinned_songs(),
		[&"motif_loch_mor_calling", &"motif_loch_mor_unbinding"] as Array[StringName],
		"v1 fallback must pin unlocked motifs"
	)
	assert_eq(WorldState.active_song_id, &"motif_loch_mor_calling", "v1 fallback must focus first pinned song")

	# 3. Corrupt/oversized pinned list clamps to 4 and always includes active song
	var big_dict: Dictionary = SaveCoordinator.serialize_state_to_dict(&"manual")
	var big_knowledge: Dictionary = _read_dict(big_dict, "player_knowledge")
	big_knowledge["pinned_song_ids"] = ["s1", "s2", "s3", "s4", "s5", "s6"]
	big_knowledge["active_song_id"] = "s6"
	WorldState.reset_for_test()
	assert_true(SaveCoordinator.apply_state_dict(big_dict))
	assert_eq(WorldState.get_pinned_songs().size(), WorldState.MAX_PINNED_SONGS)
	assert_true(WorldState.is_song_pinned(&"s6"), "Active song must always be present in the pinned deck")
	assert_eq(WorldState.active_song_id, &"s6")
