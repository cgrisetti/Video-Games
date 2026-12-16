extends GutTest

const SURFACE_PATHS: Array[String] = [
	"res://data/surfaces/dry_basalt.tres",
	"res://data/surfaces/heather_moor.tres",
	"res://data/surfaces/sheep_trail.tres",
	"res://data/surfaces/wet_peat.tres",
	"res://data/surfaces/loose_scree.tres",
	"res://data/surfaces/mire_margin.tres",
	"res://data/surfaces/surge_flooded.tres",
	"res://data/surfaces/lethal_bog_tarn.tres",
]

const DIFFICULTY_PATHS: Array[String] = [
	"res://data/difficulty/story.tres",
	"res://data/difficulty/wayfarer.tres",
	"res://data/difficulty/mythic.tres",
]

const REQUIRED_ACTIONS: Array[StringName] = [
	&"move_forward",
	&"move_back",
	&"move_left",
	&"move_right",
	&"stride_gear_up",
	&"stride_gear_down",
	&"sprint",
	&"camera_look_up",
	&"camera_look_down",
	&"camera_look_left",
	&"camera_look_right",
	&"mantle",
	&"evade",
	&"ward_disrupt",
	&"interact",
	&"listening_gaze",
	&"instrument_ready",
	&"primary_action_rt",
	&"strum_alt",
	&"cycle_active_song",
	&"folio_quick",
	&"folio_full",
	&"pause_menu",
]

const REQUIRED_AUDIO_BUSES: Array[StringName] = [
	&"Master",
	&"AmbientWind",
	&"SpatialWorld",
	&"ReverbGlen",
	&"HearthWarmth",
	&"Instrument",
	&"Foley",
	&"VoiceHum",
]


func test_all_surface_profiles_load_and_match_spec() -> void:
	var by_id: Dictionary[StringName, SurfaceProfile] = {}
	for path: String in SURFACE_PATHS:
		var res: Resource = load(path)
		assert_not_null(res, "Expected SurfaceProfile at %s" % path)
		assert_true(res is SurfaceProfile, "Resource at %s must be SurfaceProfile" % path)
		var profile: SurfaceProfile = res as SurfaceProfile
		assert_ne(profile.surface_id, &"", "SurfaceProfile surface_id must not be empty")
		by_id[profile.surface_id] = profile

	assert_eq(by_id.size(), 8, "All 8 SurfaceProfile resources must have unique IDs")

	var dry_basalt: SurfaceProfile = by_id[&"DRY_BASALT"]
	assert_almost_eq(dry_basalt.speed_multiplier, 1.0, 0.001)
	assert_true(dry_basalt.allow_breadcrumb_save)
	assert_false(dry_basalt.is_lethal_hazard)

	var loose_scree: SurfaceProfile = by_id[&"LOOSE_SCREE"]
	assert_almost_eq(loose_scree.scree_slip_threshold_deg, 22.0, 0.001)
	assert_gt(loose_scree.scree_slip_accel, 0.0)
	assert_false(loose_scree.allow_breadcrumb_save)

	var wet_peat: SurfaceProfile = by_id[&"WET_PEAT"]
	assert_almost_eq(wet_peat.speed_multiplier, 0.60, 0.001)
	assert_almost_eq(wet_peat.sink_offset_m, 0.06, 0.001)
	assert_almost_eq(wet_peat.evade_distance_mult, 0.55, 0.001)
	assert_false(wet_peat.allow_breadcrumb_save)

	var mire_margin: SurfaceProfile = by_id[&"MIRE_MARGIN"]
	assert_almost_eq(mire_margin.speed_multiplier, 0.48, 0.001)
	assert_almost_eq(mire_margin.sink_offset_m, 0.14, 0.001)
	assert_almost_eq(mire_margin.evade_distance_mult, 0.55, 0.001)
	assert_false(mire_margin.allow_breadcrumb_save)

	var lethal_tarn: SurfaceProfile = by_id[&"LETHAL_BOG_TARN"]
	assert_almost_eq(lethal_tarn.speed_multiplier, 0.25, 0.001)
	assert_true(lethal_tarn.is_lethal_hazard)
	assert_false(lethal_tarn.allow_breadcrumb_save)


func test_difficulty_configs_load_and_match_spec() -> void:
	var by_id: Dictionary[StringName, DifficultyConfig] = {}
	for path: String in DIFFICULTY_PATHS:
		var res: Resource = load(path)
		assert_not_null(res, "Expected DifficultyConfig at %s" % path)
		assert_true(res is DifficultyConfig)
		var cfg: DifficultyConfig = res as DifficultyConfig
		by_id[cfg.preset_id] = cfg

	var story: DifficultyConfig = by_id[&"story"]
	assert_eq(story.max_vitality_hits, 4)
	assert_almost_eq(story.incoming_damage_mult, 0.5, 0.001)
	assert_almost_eq(story.base_unbinding_window_sec, 22.0, 0.001)
	assert_almost_eq(story.max_strum_gap_sec, 3.4, 0.001)

	var wayfarer: DifficultyConfig = by_id[&"wayfarer"]
	assert_eq(wayfarer.max_vitality_hits, 3)
	assert_almost_eq(wayfarer.incoming_damage_mult, 1.0, 0.001)
	assert_almost_eq(wayfarer.base_unbinding_window_sec, 16.5, 0.001)
	assert_almost_eq(wayfarer.max_strum_gap_sec, 2.6, 0.001)

	var mythic: DifficultyConfig = by_id[&"mythic"]
	assert_eq(mythic.max_vitality_hits, 3)
	assert_almost_eq(mythic.incoming_damage_mult, 1.5, 0.001)
	assert_almost_eq(mythic.base_unbinding_window_sec, 11.5, 0.001)
	assert_almost_eq(mythic.max_strum_gap_sec, 1.9, 0.001)


func test_input_map_has_all_actions_and_never_hardcodes_device_zero() -> void:
	for action_name: StringName in REQUIRED_ACTIONS:
		assert_true(InputMap.has_action(action_name), "Missing InputMap action: %s" % String(action_name))
		var events: Array[InputEvent] = InputMap.action_get_events(action_name)
		assert_gt(events.size(), 0, "Action %s must have at least one bound event" % String(action_name))
		for ev: InputEvent in events:
			assert_eq(
				ev.device,
				-1,
				"ADR-004 violation: action %s hardcodes device ID %d instead of -1 (all devices)" % [String(action_name), ev.device]
			)


func test_audio_bus_layout_matches_tech_design() -> void:
	for bus_name: StringName in REQUIRED_AUDIO_BUSES:
		var idx: int = AudioServer.get_bus_index(bus_name)
		assert_ne(idx, -1, "Missing required audio bus: %s" % String(bus_name))
	var reverb_idx: int = AudioServer.get_bus_index(&"ReverbGlen")
	assert_eq(AudioServer.get_bus_send(reverb_idx), &"SpatialWorld")


func test_m0_boot_stub_and_pause_menu_instantiate_cleanly() -> void:
	var packed: Resource = load("res://scenes/m0_greybox_hill/m0_boot_stub.tscn")
	assert_true(packed is PackedScene, "m0_boot_stub.tscn must load as PackedScene")
	var instance: Node = (packed as PackedScene).instantiate()
	add_child_autofree(instance)
	var pause_menu: Node = instance.get_node_or_null("M0PauseMenu")
	assert_not_null(pause_menu, "M0BootStub must host M0PauseMenu")
	assert_true(pause_menu is M0PauseMenu)
	assert_false((pause_menu as M0PauseMenu).visible, "Pause menu must start hidden")

