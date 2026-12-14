extends GutTest

const TEST_PIN_DIR: String = "user://test_playtest_pins"


func before_each() -> void:
	WorldState.reset_for_test()
	InputRouter.reset_for_test()
	PlaytestPin.reset_for_test(TEST_PIN_DIR)
	_clean_test_dir()


func after_each() -> void:
	InputRouter.set_replay_mode(false)
	PlaytestPin.reset_for_test("")
	_clean_test_dir()


func _clean_test_dir() -> void:
	var abs_dir: String = ProjectSettings.globalize_path(TEST_PIN_DIR)
	var da: DirAccess = DirAccess.open(abs_dir)
	if da == null:
		return
	da.list_dir_begin()
	var fname: String = da.get_next()
	while not fname.is_empty():
		if not da.current_is_dir():
			var _rm_err: int = da.remove(fname)
		fname = da.get_next()
	da.list_dir_end()


func test_event_ring_buffer_tracks_signals_and_caps_at_max() -> void:
	EventBus.surface_changed.emit(&"MIRE_MARGIN", false)
	EventBus.camera_state_changed.emit(&"LISTENING_GAZE")
	EventBus.myth_state_changed.emit(&"kelpie_loch_mor", &"DORMANT_INVESTIGATION", &"SURGE_WAVE")
	EventBus.exertion_changed.emit(0.62)

	assert_eq(PlaytestPin.last_surface_id, &"MIRE_MARGIN")
	assert_eq(PlaytestPin.last_camera_state, &"LISTENING_GAZE")
	assert_eq(PlaytestPin.last_myth_state, &"SURGE_WAVE")
	assert_almost_eq(PlaytestPin.last_exertion_ratio, 0.62, 0.001)

	for i: int in range(25):
		PlaytestPin.record_event("synthetic_%d" % i)

	var events: Array[String] = PlaytestPin.get_recent_events()
	assert_eq(events.size(), PlaytestPin.MAX_RECENT_EVENTS)
	assert_eq(events[events.size() - 1], "synthetic_24")


func _v_int(d: Dictionary, k: String) -> int:
	var v: Variant = d.get(k, 0)
	if v is int:
		return v
	if v is float:
		var fv: float = v
		return int(fv)
	return 0


func _v_str(d: Dictionary, k: String) -> String:
	var v: Variant = d.get(k, "")
	return v if v is String else ""


func _v_bool(d: Dictionary, k: String) -> bool:
	var v: Variant = d.get(k, false)
	return v if v is bool else false


func test_build_snapshot_and_save_pin_json_plus_png_round_trip() -> void:
	WorldState.active_domain_id = &"loch_mor"
	WorldState.player_position = Vector3(84.25, 1.65, 10.5)
	WorldState.vitality_hits = 2
	WorldState.is_chilled_soaked = true
	var _logged: bool = WorldState.log_clue(&"clue_star_water")
	EventBus.surface_changed.emit(&"DRY_BASALT", false)
	EventBus.camera_state_changed.emit(&"CONTEST_HAZARD")
	EventBus.myth_state_changed.emit(&"kelpie_loch_mor", &"CALLING_RITE", &"SURGE_WAVE")

	var snapshot: Dictionary = PlaytestPin.build_telemetry_snapshot("Basalt rim lighting check")
	assert_eq(_v_int(snapshot, "schema_version"), PlaytestPin.SCHEMA_VERSION)
	assert_eq(_v_str(snapshot, "domain_id"), "loch_mor")
	assert_eq(_v_str(snapshot, "surface_id"), "DRY_BASALT")
	assert_eq(_v_str(snapshot, "camera_state"), "CONTEST_HAZARD")
	assert_eq(_v_str(snapshot, "myth_state"), "SURGE_WAVE")
	assert_eq(_v_int(snapshot, "vitality_hits"), 2)
	assert_true(_v_bool(snapshot, "is_chilled_soaked"))
	assert_eq(_v_int(snapshot, "logged_clue_count"), 1)
	assert_eq(_v_str(snapshot, "note"), "Basalt rim lighting check")

	var synthetic_img: Image = Image.create(32, 20, false, Image.FORMAT_RGBA8)
	synthetic_img.fill(Color(0.2, 0.3, 0.4, 1.0))

	var abs_dir: String = PlaytestPin.get_resolved_output_dir()
	var result: Dictionary = PlaytestPin.save_pin_to_dir(abs_dir, snapshot, synthetic_img)
	assert_true(_v_bool(result, "ok"), "Pin save must succeed")

	var json_path: String = _v_str(result, "json_path")
	var png_path: String = _v_str(result, "png_path")
	assert_true(FileAccess.file_exists(json_path), "Pin JSON must exist on disk")
	assert_true(FileAccess.file_exists(png_path), "Pin PNG must exist on disk")

	var parsed: Variant = JSON.parse_string(FileAccess.get_file_as_string(json_path))
	assert_true(parsed is Dictionary, "Saved pin JSON must parse cleanly")
	var parsed_dict: Dictionary = parsed if parsed is Dictionary else {}
	assert_eq(_v_str(parsed_dict, "domain_id"), "loch_mor")
	assert_eq(_v_str(parsed_dict, "image_file"), "%s.png" % _v_str(snapshot, "pin_id"))


func test_f9_capture_is_strictly_ignored_during_replay_mode() -> void:
	InputRouter.set_replay_mode(true)
	PlaytestPin.trigger_f9_capture("Should be ignored during replay")
	await get_tree().process_frame

	var abs_dir: String = PlaytestPin.get_resolved_output_dir()
	var da: DirAccess = DirAccess.open(abs_dir)
	var file_count: int = 0
	if da != null:
		da.list_dir_begin()
		var fname: String = da.get_next()
		while not fname.is_empty():
			if not da.current_is_dir():
				file_count += 1
			fname = da.get_next()
		da.list_dir_end()
	assert_eq(file_count, 0, "Replay mode must block F9 playtest pin writes")
