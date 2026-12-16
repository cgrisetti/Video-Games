extends GutTest

const TEST_SAVE_DIR: String = "user://test_saves_m1_3_fsm"
const KELPIE_CONFIG_PATH: String = "res://data/myths/kelpie_loch_mor.tres"
const DIFF_STORY_PATH: String = "res://data/difficulty/story.tres"
const DIFF_WAYFARER_PATH: String = "res://data/difficulty/wayfarer.tres"
const DIFF_MYTHIC_PATH: String = "res://data/difficulty/mythic.tres"

var _state_transitions: Array[StringName] = []
var _forgiveness_tiers: Array[int] = []
var _forgiveness_durations: Array[float] = []
var _shockwave_telegraphs: Array[float] = []
var _shockwave_evaded: Array[bool] = []
var _surge_water_samples: Array[float] = []
var _notifications_kicker: Array[String] = []
var _notifications_body: Array[String] = []
var _damage_amounts: Array[float] = []
var _damage_reasons: Array[StringName] = []


func _on_myth_state_changed(_myth_id: StringName, _prev: StringName, next_state: StringName) -> void:
	_state_transitions.append(next_state)


func _on_myth_forgiveness_changed(_myth_id: StringName, tier: int, opening_sec: float) -> void:
	_forgiveness_tiers.append(tier)
	_forgiveness_durations.append(opening_sec)


func _on_myth_shockwave_telegraphed(_myth_id: StringName, duration_sec: float) -> void:
	_shockwave_telegraphs.append(duration_sec)


func _on_myth_shockwave_resolved(_myth_id: StringName, evaded: bool) -> void:
	_shockwave_evaded.append(evaded)


func _on_myth_surge_water_changed(_domain_id: StringName, water_height_y: float) -> void:
	_surge_water_samples.append(water_height_y)


func _on_folio_notification_requested(kicker: String, body: String) -> void:
	_notifications_kicker.append(kicker)
	_notifications_body.append(body)


func _on_damage_inflicted(amount_hits: float, reason: StringName) -> void:
	_damage_amounts.append(amount_hits)
	_damage_reasons.append(reason)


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


func _load_kelpie_config() -> MythEncounterConfig:
	var res: Resource = load(KELPIE_CONFIG_PATH)
	assert_true(res is MythEncounterConfig, "Expected MythEncounterConfig at %s" % KELPIE_CONFIG_PATH)
	return res as MythEncounterConfig


func _load_difficulty(path: String) -> DifficultyConfig:
	var res: Resource = load(path)
	assert_true(res is DifficultyConfig, "Expected DifficultyConfig at %s" % path)
	return res as DifficultyConfig


func _create_fsm(diff_path: String = DIFF_WAYFARER_PATH) -> MythEncounterFSM:
	var fsm: MythEncounterFSM = MythEncounterFSM.new()
	var cfg: MythEncounterConfig = _load_kelpie_config()
	var diff: DifficultyConfig = _load_difficulty(diff_path)
	fsm.configure(cfg, diff)
	var _c: int = fsm.damage_inflicted.connect(_on_damage_inflicted)
	return fsm


func _step_for(
	fsm: MythEncounterFSM,
	total_sec: float,
	step_dt: float = 0.1,
	on_flooded_rim: bool = false,
	evade_invuln: bool = false,
	behind_cover: bool = false
) -> void:
	var remaining: float = total_sec
	while remaining > 0.0001:
		var dt: float = minf(step_dt, remaining)
		fsm.step(dt, on_flooded_rim, evade_invuln, behind_cover)
		remaining -= dt


func _advance_to_glamour_broken(fsm: MythEncounterFSM) -> void:
	assert_true(fsm.on_motif_matched(&"motif_loch_mor_calling", true))
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_CALLING_RITE)
	_step_for(fsm, MythEncounterFSM.CALLING_RITE_DURATION_SEC)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_SURGE_WAVE)
	_step_for(fsm, fsm.get_surge_duration_sec())
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_LULL_APPROACH)
	assert_true(fsm.on_guided_tool_applied(&"rowan_ash_waxed_cord", true))
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING)


func _read_bool(dict: Dictionary, key: String) -> bool:
	if dict.has(key):
		var raw: Variant = dict[key]
		if raw is bool:
			var b: bool = raw
			return b
	return false


func _read_sn(dict: Dictionary, key: String) -> StringName:
	if dict.has(key):
		var raw: Variant = dict[key]
		if raw is StringName:
			var sn: StringName = raw
			return sn
	return &""


func before_each() -> void:
	_state_transitions.clear()
	_forgiveness_tiers.clear()
	_forgiveness_durations.clear()
	_shockwave_telegraphs.clear()
	_shockwave_evaded.clear()
	_surge_water_samples.clear()
	_notifications_kicker.clear()
	_notifications_body.clear()
	_damage_amounts.clear()
	_damage_reasons.clear()

	_remove_dir_recursive(TEST_SAVE_DIR)
	WorldState.reset_for_test()
	SaveCoordinator.reset_for_test(TEST_SAVE_DIR)

	if not EventBus.myth_state_changed.is_connected(_on_myth_state_changed):
		var _c1: int = EventBus.myth_state_changed.connect(_on_myth_state_changed)
	if not EventBus.myth_forgiveness_changed.is_connected(_on_myth_forgiveness_changed):
		var _c2: int = EventBus.myth_forgiveness_changed.connect(_on_myth_forgiveness_changed)
	if not EventBus.myth_shockwave_telegraphed.is_connected(_on_myth_shockwave_telegraphed):
		var _c3: int = EventBus.myth_shockwave_telegraphed.connect(_on_myth_shockwave_telegraphed)
	if not EventBus.myth_shockwave_resolved.is_connected(_on_myth_shockwave_resolved):
		var _c4: int = EventBus.myth_shockwave_resolved.connect(_on_myth_shockwave_resolved)
	if not EventBus.myth_surge_water_changed.is_connected(_on_myth_surge_water_changed):
		var _c5: int = EventBus.myth_surge_water_changed.connect(_on_myth_surge_water_changed)
	if not EventBus.folio_notification_requested.is_connected(_on_folio_notification_requested):
		var _c6: int = EventBus.folio_notification_requested.connect(_on_folio_notification_requested)


func after_each() -> void:
	if EventBus.myth_state_changed.is_connected(_on_myth_state_changed):
		EventBus.myth_state_changed.disconnect(_on_myth_state_changed)
	if EventBus.myth_forgiveness_changed.is_connected(_on_myth_forgiveness_changed):
		EventBus.myth_forgiveness_changed.disconnect(_on_myth_forgiveness_changed)
	if EventBus.myth_shockwave_telegraphed.is_connected(_on_myth_shockwave_telegraphed):
		EventBus.myth_shockwave_telegraphed.disconnect(_on_myth_shockwave_telegraphed)
	if EventBus.myth_shockwave_resolved.is_connected(_on_myth_shockwave_resolved):
		EventBus.myth_shockwave_resolved.disconnect(_on_myth_shockwave_resolved)
	if EventBus.myth_surge_water_changed.is_connected(_on_myth_surge_water_changed):
		EventBus.myth_surge_water_changed.disconnect(_on_myth_surge_water_changed)
	if EventBus.folio_notification_requested.is_connected(_on_folio_notification_requested):
		EventBus.folio_notification_requested.disconnect(_on_folio_notification_requested)

	_remove_dir_recursive(TEST_SAVE_DIR)
	WorldState.reset_for_test()
	SaveCoordinator.reset_for_test()


func test_happy_path_three_beat_rite_and_all_states_metadata() -> void:
	var fsm: MythEncounterFSM = _create_fsm(DIFF_WAYFARER_PATH)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_DORMANT_INVESTIGATION)
	assert_false(fsm.is_hazard_active())
	assert_eq(fsm.forgiveness_tier, 3)
	assert_false(fsm.glamour_broken)

	# Calling motif must be rejected off dry basalt or with wrong motif
	assert_false(fsm.on_motif_matched(&"motif_loch_mor_calling", false), "Must require dry basalt")
	assert_false(fsm.on_motif_matched(&"motif_loch_mor_unbinding", true), "Wrong motif in dormant")
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_DORMANT_INVESTIGATION)

	# Beat 1: Calling Rite -> Surge Wave -> Lull Approach
	assert_true(fsm.on_motif_matched(&"motif_loch_mor_calling", true))
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_CALLING_RITE)
	assert_true(fsm.is_hazard_active())

	_step_for(fsm, MythEncounterFSM.CALLING_RITE_DURATION_SEC)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_SURGE_WAVE)
	assert_true(fsm.is_hazard_active())

	# Step halfway through surge wave to verify peak water height
	var surge_dur: float = fsm.get_surge_duration_sec()
	_step_for(fsm, surge_dur * 0.5, 0.1)
	assert_almost_eq(fsm.surge_water_y, 1.15, 0.05, "Surge crest must approach surge_peak_water_y")

	# Finish surge wave -> Lull Approach with calm water
	_step_for(fsm, surge_dur * 0.5, 0.1)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_LULL_APPROACH)
	assert_almost_eq(fsm.config.lull_approach_duration_sec, 10.5, 0.001, "ADR-016 poised lull approach duration")
	assert_almost_eq(fsm.surge_water_y, 0.0, 0.001, "Water must settle to surge_base_water_y after wave")
	assert_true(fsm.is_hazard_active())

	# Beat 2: Guided Tool validation and application
	assert_false(fsm.on_guided_tool_applied(&"wrong_item", true), "Wrong item must fail")
	assert_false(fsm.on_guided_tool_applied(&"rowan_ash_waxed_cord", false), "Unsuccessful throw must fail")
	assert_false(fsm.glamour_broken)

	assert_true(fsm.on_guided_tool_applied(&"rowan_ash_waxed_cord", true))
	assert_true(fsm.glamour_broken)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING)
	assert_true(fsm.is_hazard_active())
	assert_eq(_forgiveness_tiers.size(), 1)
	assert_eq(_forgiveness_tiers[0], 3)
	assert_almost_eq(_forgiveness_durations[0], 16.5, 0.001)

	# Beat 3: Unbinding motif requires dry basalt
	assert_false(fsm.on_motif_matched(&"motif_loch_mor_unbinding", false))
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING)

	var resolve_pos: Vector3 = Vector3(14.0, 2.5, -18.0)
	var resolve_yaw: float = 1.25
	assert_true(fsm.on_motif_matched(&"motif_loch_mor_unbinding", true, resolve_pos, resolve_yaw))
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_RESOLVED_GLEN)
	assert_false(fsm.is_hazard_active())
	assert_false(fsm.is_shockwave_telegraphing)
	assert_almost_eq(fsm.surge_water_y, 0.0, 0.001)

	# Verify WorldState, Tier 2 Milestone save, and Folio notification
	assert_true(WorldState.is_domain_resolved(&"loch_mor"))
	var milestone_path: String = SaveCoordinator.get_milestone_save_path("loch_mor_resolved")
	assert_true(FileAccess.file_exists(milestone_path), "Milestone save milestone_loch_mor_resolved.json must exist")
	assert_eq(_notifications_kicker.size(), 1)
	assert_eq(_notifications_kicker[0], "Glen Unbound")
	assert_eq(_notifications_body[0], "Loch Mór reflects true sky once more.")

	# Verify state transition trace
	assert_eq(_state_transitions.size(), 5)
	assert_eq(_state_transitions[0], MythEncounterFSM.STATE_CALLING_RITE)
	assert_eq(_state_transitions[1], MythEncounterFSM.STATE_SURGE_WAVE)
	assert_eq(_state_transitions[2], MythEncounterFSM.STATE_LULL_APPROACH)
	assert_eq(_state_transitions[3], MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING)
	assert_eq(_state_transitions[4], MythEncounterFSM.STATE_RESOLVED_GLEN)

	# Re-configuring a new FSM against resolved WorldState starts in RESOLVED_GLEN
	var reloaded_fsm: MythEncounterFSM = _create_fsm(DIFF_WAYFARER_PATH)
	assert_eq(reloaded_fsm.current_state, MythEncounterFSM.STATE_RESOLVED_GLEN)
	reloaded_fsm.reset_encounter(true)
	assert_eq(reloaded_fsm.current_state, MythEncounterFSM.STATE_RESOLVED_GLEN)
	reloaded_fsm.reset_encounter(false)
	assert_eq(reloaded_fsm.current_state, MythEncounterFSM.STATE_DORMANT_INVESTIGATION)


func test_unprepared_tarn_failure_loop_and_atomic_recovery() -> void:
	assert_true(SaveCoordinator.stamp_threshold_cairn(&"loch_mor", &"cairn_loch_mor_south"))
	var _added: int = WorldState.add_item(&"rowan_ash_waxed_cord", 1)
	assert_true(WorldState.consume_item(&"rowan_ash_waxed_cord", 1))
	WorldState.record_spent_rite_item(&"loch_mor", &"rowan_ash_waxed_cord", 1)
	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 0)

	var fsm: MythEncounterFSM = _create_fsm(DIFF_WAYFARER_PATH)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_DORMANT_INVESTIGATION)

	# Enter lethal tarn unprepared -> UNPREPARED_LURE
	assert_true(fsm.on_entered_lethal_tarn())
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_UNPREPARED_LURE)
	assert_true(fsm.is_hazard_active())
	# Re-entering tarn while already in UNPREPARED_LURE returns false
	assert_false(fsm.on_entered_lethal_tarn())

	# Step through UNPREPARED_LURE -> THRESHOLD_RECOVERY
	_step_for(fsm, MythEncounterFSM.UNPREPARED_LURE_DURATION_SEC, 0.1)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_THRESHOLD_RECOVERY)
	assert_false(fsm.is_hazard_active())
	assert_false(fsm.on_entered_lethal_tarn(), "Tarn entry must return false during THRESHOLD_RECOVERY")

	# Verify immediate 3-scope transactional recovery effects
	assert_true(WorldState.has_clue(&"clue_pulled_under"), "Failure clue must be logged monotonically")
	assert_true(WorldState.is_chilled_soaked, "Threshold Recovery must apply Chilled/Soaked")
	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 1, "Spent Waxed Cord must be atomically refunded")
	assert_eq(_read_sn(fsm.last_recovery_summary, "domain_id"), &"loch_mor")
	assert_eq(_read_sn(fsm.last_recovery_summary, "failure_clue_id"), &"clue_pulled_under")
	assert_true(_read_bool(fsm.last_recovery_summary, "failure_clue_newly_logged"))
	assert_true(_read_bool(fsm.last_recovery_summary, "persisted"))

	# Recovery completes in 6.5 s (< 30 s) and returns to DORMANT_INVESTIGATION
	_step_for(fsm, 6.4, 0.1)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_THRESHOLD_RECOVERY)
	_step_for(fsm, 0.1, 0.1)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_DORMANT_INVESTIGATION)
	assert_almost_eq(fsm.last_recovery_duration_sec, 6.5, 0.05)
	assert_lt(fsm.last_recovery_duration_sec, 30.0)
	assert_almost_eq(fsm.vitality_hits_remaining, 3.0, 0.001)

	# Active-encounter tarn entry jumps directly to THRESHOLD_RECOVERY without duplicating refunded cord
	assert_true(fsm.on_motif_matched(&"motif_loch_mor_calling", true))
	_step_for(fsm, MythEncounterFSM.CALLING_RITE_DURATION_SEC)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_SURGE_WAVE)
	assert_true(fsm.on_entered_lethal_tarn())
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_THRESHOLD_RECOVERY)
	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 1, "No double-refund on second recovery")
	assert_false(_read_bool(fsm.last_recovery_summary, "failure_clue_newly_logged"))

	# Resolved glen ignores lethal tarn trigger
	WorldState.mark_domain_resolved(&"loch_mor", true)
	fsm.reset_encounter(true)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_RESOLVED_GLEN)
	assert_false(fsm.on_entered_lethal_tarn())


func test_difficulty_preset_scaling_story_wayfarer_mythic() -> void:
	var story_fsm: MythEncounterFSM = _create_fsm(DIFF_STORY_PATH)
	var wayfarer_fsm: MythEncounterFSM = _create_fsm(DIFF_WAYFARER_PATH)
	var mythic_fsm: MythEncounterFSM = _create_fsm(DIFF_MYTHIC_PATH)

	# Vitality scaling
	assert_almost_eq(story_fsm.vitality_hits_remaining, 4.0, 0.001)
	assert_almost_eq(wayfarer_fsm.vitality_hits_remaining, 3.0, 0.001)
	assert_almost_eq(mythic_fsm.vitality_hits_remaining, 3.0, 0.001)

	# Opening duration scaling across forgiveness tiers 3 -> 2 -> 1 -> 0 (ADR-016 poised presets)
	assert_almost_eq(story_fsm.get_opening_duration_sec(3), 22.0, 0.001)
	assert_almost_eq(story_fsm.get_opening_duration_sec(2), 22.0 * 0.90625, 0.001)
	assert_almost_eq(story_fsm.get_opening_duration_sec(1), 22.0 * 0.825, 0.001)
	assert_almost_eq(story_fsm.get_opening_duration_sec(0), 22.0 * 0.75, 0.001)

	assert_almost_eq(wayfarer_fsm.get_opening_duration_sec(3), 16.5, 0.001)
	assert_almost_eq(wayfarer_fsm.get_opening_duration_sec(2), 16.5 * 0.85, 0.001)
	assert_almost_eq(wayfarer_fsm.get_opening_duration_sec(1), 16.5 * 0.72, 0.001)
	assert_almost_eq(wayfarer_fsm.get_opening_duration_sec(0), 16.5 * 0.60, 0.001)

	assert_almost_eq(mythic_fsm.get_opening_duration_sec(3), 11.5, 0.001)
	assert_almost_eq(mythic_fsm.get_opening_duration_sec(2), 11.5 * 0.8125, 0.001)
	assert_almost_eq(mythic_fsm.get_opening_duration_sec(1), 11.5 * 0.65, 0.001)
	assert_almost_eq(mythic_fsm.get_opening_duration_sec(0), 11.5 * 0.50, 0.001)

	# Surge wave speed scaling (higher surge_speed_mult -> shorter wave duration)
	assert_almost_eq(story_fsm.get_surge_duration_sec(), 9.0 / 0.8, 0.001)
	assert_almost_eq(wayfarer_fsm.get_surge_duration_sec(), 9.0, 0.001)
	assert_almost_eq(mythic_fsm.get_surge_duration_sec(), 9.0 / 1.2, 0.001)
	assert_gt(story_fsm.get_surge_duration_sec(), wayfarer_fsm.get_surge_duration_sec())
	assert_gt(wayfarer_fsm.get_surge_duration_sec(), mythic_fsm.get_surge_duration_sec())

	# Incoming damage multiplier scaling via surge crest hit
	var test_fsms: Array[MythEncounterFSM] = [story_fsm, wayfarer_fsm, mythic_fsm]
	var expected_dmg: Array[float] = [0.5, 1.0, 1.5]
	for idx: int in range(test_fsms.size()):
		var f: MythEncounterFSM = test_fsms[idx]
		assert_true(f.on_motif_matched(&"motif_loch_mor_calling", true))
		_step_for(f, MythEncounterFSM.CALLING_RITE_DURATION_SEC)
		assert_eq(f.current_state, MythEncounterFSM.STATE_SURGE_WAVE)
		_step_for(f, f.get_surge_duration_sec() * 0.5, 0.1, true, false, false)
		assert_almost_eq(f.last_damage_dealt, expected_dmg[idx], 0.001)


func test_diminishing_forgiveness_preserves_glamour_broken_across_cycles() -> void:
	var fsm: MythEncounterFSM = _create_fsm(DIFF_WAYFARER_PATH)
	_advance_to_glamour_broken(fsm)

	var expected_tiers: Array[int] = [2, 1, 0, 0]
	var expected_durations: Array[float] = [
		16.5 * 0.85,
		16.5 * 0.72,
		16.5 * 0.60,
		16.5 * 0.60,
	]

	for cycle_idx: int in range(expected_tiers.size()):
		var prev_surge_dur: float = fsm.get_surge_duration_sec()
		var open_dur: float = fsm.current_phase_duration_sec
		_step_for(fsm, open_dur, 0.1)

		assert_true(fsm.is_shockwave_telegraphing, "Opening timeout must telegraph shockwave")
		assert_eq(fsm.forgiveness_tier, expected_tiers[cycle_idx])
		assert_almost_eq(fsm.get_opening_duration_sec(), expected_durations[cycle_idx], 0.001)
		if cycle_idx < 3:
			assert_lt(fsm.get_surge_duration_sec(), prev_surge_dur, "Lower forgiveness tier must speed up surge wave")

		# Evade shockwave cleanly -> returns to SURGE_WAVE keeping glamour_broken == true
		_step_for(fsm, MythEncounterFSM.SHOCKWAVE_TELEGRAPH_SEC, 0.05, false, true, false)
		assert_eq(fsm.current_state, MythEncounterFSM.STATE_SURGE_WAVE)
		assert_true(fsm.glamour_broken, "glamour_broken must persist across surge reset")

		# Complete SURGE_WAVE -> must re-enter GLAMOUR_BROKEN_OPENING directly (skipping LULL_APPROACH)
		_step_for(fsm, fsm.get_surge_duration_sec(), 0.1)
		assert_eq(fsm.current_state, MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING)
		assert_true(fsm.glamour_broken)
		assert_almost_eq(fsm.current_phase_duration_sec, expected_durations[cycle_idx], 0.001)

	# Verify forgiveness signal history: initial 3 + 4 decrements (2, 1, 0, 0)
	assert_eq(_forgiveness_tiers.size(), 5)
	assert_eq(_forgiveness_tiers[0], 3)
	assert_eq(_forgiveness_tiers[1], 2)
	assert_eq(_forgiveness_tiers[2], 1)
	assert_eq(_forgiveness_tiers[3], 0)
	assert_eq(_forgiveness_tiers[4], 0)
	assert_eq(_damage_amounts.size(), 0, "Evaded shockwaves must deal zero damage")

	# Unbinding still succeeds at forgiveness floor tier 0
	assert_true(fsm.on_motif_matched(&"motif_loch_mor_unbinding", true))
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_RESOLVED_GLEN)


func test_shockwave_backlash_evade_cover_hit_depletion_and_ward_disrupt() -> void:
	# Part A: Ward-Disrupt deflects surge crest hit and resets LULL_APPROACH cleanly
	var fsm: MythEncounterFSM = _create_fsm(DIFF_MYTHIC_PATH)
	assert_true(fsm.on_motif_matched(&"motif_loch_mor_calling", true))
	_step_for(fsm, MythEncounterFSM.CALLING_RITE_DURATION_SEC)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_SURGE_WAVE)

	assert_true(fsm.on_ward_disrupt(), "Ward-Disrupt in SURGE_WAVE must buffer deflection")
	assert_true(fsm.ward_disrupt_buffered)
	_step_for(fsm, fsm.get_surge_duration_sec(), 0.1, true, false, false)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_LULL_APPROACH)
	assert_eq(_damage_amounts.size(), 0, "Buffered Ward-Disrupt must negate surge crest damage")

	# Ward-Disrupt in LULL_APPROACH transitions back to SURGE_WAVE with ward_disrupt_buffered = true
	assert_true(fsm.on_ward_disrupt(), "Ward-Disrupt in LULL_APPROACH must create reset breathing space")
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_SURGE_WAVE)
	assert_true(fsm.ward_disrupt_buffered)
	_step_for(fsm, fsm.get_surge_duration_sec(), 0.1, true, false, false)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_LULL_APPROACH)
	assert_eq(_damage_amounts.size(), 0, "Reset SURGE_WAVE with buffered Ward-Disrupt must also deflect crest")

	# Part B: Shockwave 1.15 s telegraph — safe cover evade, then 2 Mythic hits (1.5 each) deplete 3.0 vitality
	assert_true(fsm.on_guided_tool_applied(&"rowan_ash_waxed_cord", true))
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING)

	# Opening 1 timeout -> telegraph 1.15 s -> evade via safe cover
	_step_for(fsm, fsm.current_phase_duration_sec, 0.1)
	assert_true(fsm.is_shockwave_telegraphing)
	assert_almost_eq(fsm.shockwave_remaining_sec, MythEncounterFSM.SHOCKWAVE_TELEGRAPH_SEC, 0.001)
	assert_eq(_shockwave_telegraphs.size(), 1)
	assert_almost_eq(_shockwave_telegraphs[0], 1.15, 0.001)

	# Stepping 1.10 s keeps shockwave active; final 0.05 s resolves as evaded via safe cover
	_step_for(fsm, 1.10, 0.05, false, false, true)
	assert_true(fsm.is_shockwave_telegraphing)
	_step_for(fsm, 0.05, 0.05, false, false, true)
	assert_false(fsm.is_shockwave_telegraphing)
	assert_eq(_shockwave_evaded.size(), 1)
	assert_true(_shockwave_evaded[0])
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_SURGE_WAVE)
	assert_almost_eq(fsm.vitality_hits_remaining, 3.0, 0.001)

	# Return to opening 2 -> take direct shockwave hit #1 (1.5 dmg on Mythic -> 1.5 remaining)
	_step_for(fsm, fsm.get_surge_duration_sec(), 0.1)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING)
	_step_for(fsm, fsm.current_phase_duration_sec, 0.1)
	_step_for(fsm, MythEncounterFSM.SHOCKWAVE_TELEGRAPH_SEC, 0.05, false, false, false)
	assert_eq(_shockwave_evaded.size(), 2)
	assert_false(_shockwave_evaded[1])
	assert_eq(_damage_amounts.size(), 1)
	assert_almost_eq(_damage_amounts[0], 1.5, 0.001)
	assert_eq(_damage_reasons[0], &"shockwave_backlash")
	assert_almost_eq(fsm.vitality_hits_remaining, 1.5, 0.001)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_SURGE_WAVE)

	# Return to opening 3 -> take direct shockwave hit #2 (1.5 dmg -> 0.0 remaining -> THRESHOLD_RECOVERY)
	_step_for(fsm, fsm.get_surge_duration_sec(), 0.1)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING)
	_step_for(fsm, fsm.current_phase_duration_sec, 0.1)
	_step_for(fsm, MythEncounterFSM.SHOCKWAVE_TELEGRAPH_SEC, 0.05, false, false, false)
	assert_eq(_damage_amounts.size(), 2)
	assert_almost_eq(_damage_amounts[1], 1.5, 0.001)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_THRESHOLD_RECOVERY)
	assert_false(fsm.glamour_broken, "Threshold Recovery must reset glamour_broken")
	assert_eq(fsm.forgiveness_tier, 3, "Threshold Recovery must reset forgiveness_tier")

	# Verify on_vitality_depleted() guard behavior
	assert_false(fsm.on_vitality_depleted(), "Inactive THRESHOLD_RECOVERY must return false")
	_step_for(fsm, MythEncounterFSM.THRESHOLD_RECOVERY_DURATION_SEC, 0.1)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_DORMANT_INVESTIGATION)
	assert_false(fsm.on_vitality_depleted(), "DORMANT_INVESTIGATION must return false")
	assert_true(fsm.on_motif_matched(&"motif_loch_mor_calling", true))
	assert_true(fsm.on_vitality_depleted(), "Active CALLING_RITE must transition to THRESHOLD_RECOVERY")
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_THRESHOLD_RECOVERY)


func test_perimeter_disengage_resets_forgiveness_calms_water_and_refunds_cord() -> void:
	var _added: int = WorldState.add_item(&"rowan_ash_waxed_cord", 1)
	assert_true(WorldState.consume_item(&"rowan_ash_waxed_cord", 1))
	WorldState.record_spent_rite_item(&"loch_mor", &"rowan_ash_waxed_cord", 1)
	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 0)

	var fsm: MythEncounterFSM = _create_fsm(DIFF_WAYFARER_PATH)
	assert_false(fsm.on_perimeter_disengage(), "Disengage must return false in DORMANT_INVESTIGATION")

	_advance_to_glamour_broken(fsm)
	# Let opening expire once to drop forgiveness_tier from 3 to 2 and enter shockwave telegraph
	_step_for(fsm, fsm.current_phase_duration_sec, 0.1)
	assert_eq(fsm.forgiveness_tier, 2)
	assert_true(fsm.is_shockwave_telegraphing)

	# Evade shockwave and rise halfway into SURGE_WAVE so water is elevated
	_step_for(fsm, MythEncounterFSM.SHOCKWAVE_TELEGRAPH_SEC, 0.05, false, true, false)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_SURGE_WAVE)
	_step_for(fsm, fsm.get_surge_duration_sec() * 0.5, 0.1)
	assert_gt(fsm.surge_water_y, 0.5)

	_surge_water_samples.clear()
	assert_true(fsm.on_perimeter_disengage(), "Disengage must succeed in SURGE_WAVE")
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_DORMANT_INVESTIGATION)
	assert_eq(fsm.forgiveness_tier, 3, "Disengage must restore forgiveness_tier to 3")
	assert_false(fsm.glamour_broken, "Disengage must clear glamour_broken")
	assert_false(fsm.is_shockwave_telegraphing)
	assert_almost_eq(fsm.surge_water_y, 0.0, 0.001, "Disengage must calm surge water")
	assert_gt(_surge_water_samples.size(), 0)
	assert_almost_eq(_surge_water_samples[_surge_water_samples.size() - 1], 0.0, 0.001)
	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 1, "Disengage must refund spent domain cord")
	assert_false(WorldState.is_chilled_soaked, "Graceful perimeter disengage must not apply Chilled/Soaked")

	# Disengage also works during LULL_APPROACH timeout looping back to SURGE_WAVE
	assert_true(fsm.on_motif_matched(&"motif_loch_mor_calling", true))
	_step_for(fsm, MythEncounterFSM.CALLING_RITE_DURATION_SEC)
	_step_for(fsm, fsm.get_surge_duration_sec())
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_LULL_APPROACH)
	_step_for(fsm, fsm.config.lull_approach_duration_sec)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_SURGE_WAVE, "Lull timeout must loop back to SURGE_WAVE")
	assert_true(fsm.on_perimeter_disengage())
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_DORMANT_INVESTIGATION)
