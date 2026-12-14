extends GutTest

var _depleted_count: int = 0
var _last_chilled: bool = false


func before_each() -> void:
	WorldState.reset_for_test()
	InputRouter.reset_for_test()
	_depleted_count = 0
	_last_chilled = false
	if not EventBus.vitality_depleted.is_connected(_on_depleted):
		var _e1: int = EventBus.vitality_depleted.connect(_on_depleted)
	if not EventBus.chilled_soaked_changed.is_connected(_on_chilled):
		var _e2: int = EventBus.chilled_soaked_changed.connect(_on_chilled)


func after_each() -> void:
	if EventBus.vitality_depleted.is_connected(_on_depleted):
		EventBus.vitality_depleted.disconnect(_on_depleted)
	if EventBus.chilled_soaked_changed.is_connected(_on_chilled):
		EventBus.chilled_soaked_changed.disconnect(_on_chilled)
	WorldState.reset_for_test()
	InputRouter.reset_for_test()


func _on_depleted() -> void:
	_depleted_count += 1


func _on_chilled(enabled: bool) -> void:
	_last_chilled = enabled


func test_vitality_difficulty_hit_pools_and_damage_multipliers() -> void:
	var vit: VitalityComponent = VitalityComponent.new()
	add_child_autofree(vit)

	var story: DifficultyConfig = load("res://data/difficulty/story.tres") as DifficultyConfig
	vit.configure_from_difficulty(story)
	assert_eq(vit.get_max_hits(), 4)
	assert_true(vit.apply_damage(1.0))
	assert_almost_eq(vit.current_vitality, 3.5, 0.001, "Story incoming_damage_mult 0.5x")

	var wayfarer: DifficultyConfig = load("res://data/difficulty/wayfarer.tres") as DifficultyConfig
	vit.configure_from_difficulty(wayfarer)
	assert_eq(vit.get_max_hits(), 3)
	assert_true(vit.apply_damage(1.0))
	assert_true(vit.apply_damage(1.0))
	assert_eq(_depleted_count, 0)
	assert_true(vit.apply_damage(1.0))
	assert_true(vit.is_depleted)
	assert_eq(_depleted_count, 1)

	var mythic: DifficultyConfig = load("res://data/difficulty/mythic.tres") as DifficultyConfig
	vit.configure_from_difficulty(mythic)
	assert_eq(vit.get_max_hits(), 3)
	assert_true(vit.apply_damage(1.0))
	assert_almost_eq(vit.current_vitality, 1.5, 0.001, "Mythic incoming_damage_mult 1.5x")
	assert_true(vit.apply_damage(1.0))
	assert_true(vit.is_depleted)
	assert_eq(_depleted_count, 2)


func test_vitality_evade_180ms_iframe_window() -> void:
	var vit: VitalityComponent = VitalityComponent.new()
	add_child_autofree(vit)
	vit.set_evade_invulnerable(0.18)

	assert_false(vit.apply_damage(1.0), "Damage during 0.18s Evade i-frame must be ignored")
	vit.step(0.10)
	assert_false(vit.apply_damage(1.0), "Damage at 0.10s inside Evade i-frame must still be ignored")
	vit.step(0.10)
	assert_true(vit.apply_damage(1.0), "Damage after 0.18s Evade i-frame expires must apply")


func test_exertion_chilled_multiplier_speed_taper_and_hearth_clear() -> void:
	var ex_dry: ExertionComponent = ExertionComponent.new()
	var ex_chilled: ExertionComponent = ExertionComponent.new()
	add_child_autofree(ex_dry)
	add_child_autofree(ex_chilled)

	var dry_profile: SurfaceProfile = load("res://data/surfaces/dry_basalt.tres") as SurfaceProfile
	ex_chilled.set_chilled_soaked(true)
	assert_true(_last_chilled)

	ex_dry.step_exertion(1.0, true, true, dry_profile)
	ex_chilled.step_exertion(1.0, true, true, dry_profile)
	assert_almost_eq(ex_chilled.exertion / ex_dry.exertion, 1.4, 0.01, "Chilled/Soaked must multiply exertion onset by 1.4x")

	# Push exertion above 0.75 -> verify -15% top-speed taper (0.85)
	ex_chilled.step_exertion(3.0, true, true, dry_profile)
	assert_gt(ex_chilled.exertion, 0.75)
	assert_almost_eq(ex_chilled.get_speed_taper_multiplier(), 0.85, 0.001)

	# Dry recovery when walking/still recovers at 0.25/s
	var before_rec: float = ex_dry.exertion
	ex_dry.step_exertion(0.5, false, false, dry_profile)
	assert_almost_eq(before_rec - ex_dry.exertion, 0.125, 0.005)

	# Hearth clear resets Chilled/Soaked and exertion
	ex_chilled.clear_chilled_at_hearth()
	assert_false(ex_chilled.is_chilled_soaked)
	assert_false(_last_chilled)
	assert_almost_eq(ex_chilled.exertion, 0.0, 0.001)
	assert_almost_eq(ex_chilled.get_speed_taper_multiplier(), 1.0, 0.001)


func test_m0_audio_director_cues_swapping_and_chilled_lowpass_bus_toggle() -> void:
	var audio: M0AudioDirector = M0AudioDirector.new()
	add_child_autofree(audio)

	assert_not_null(audio.get_cue_stream(&"step_dry_basalt"))
	assert_not_null(audio.get_cue_stream(&"step_mire_margin"))
	assert_not_null(audio.get_cue_stream(&"mantle_reject"))
	assert_not_null(audio.get_cue_stream(&"ward_disrupt"))

	var replacement: AudioStreamWAV = AudioStreamWAV.new()
	audio.set_cue_stream(&"step_dry_basalt", replacement)
	assert_eq(audio.get_cue_stream(&"step_dry_basalt"), replacement, "Cue interface must support hot-swapping M1 .wav stems")

	EventBus.chilled_soaked_changed.emit(true)
	assert_true(audio.is_chilled_lowpass_enabled())
	var wind_idx: int = AudioServer.get_bus_index(&"AmbientWind")
	assert_true(AudioServer.is_bus_effect_enabled(wind_idx, 0), "AmbientWind ChilledLowPass must enable when Chilled/Soaked")

	EventBus.chilled_soaked_changed.emit(false)
	assert_false(audio.is_chilled_lowpass_enabled())
	assert_false(AudioServer.is_bus_effect_enabled(wind_idx, 0), "AmbientWind ChilledLowPass must disable when warmed")


func test_m0_greybox_hill_scene_instantiates_cleanly() -> void:
	var packed: Resource = load("res://scenes/m0_greybox_hill/m0_greybox_hill.tscn")
	assert_true(packed is PackedScene, "m0_greybox_hill.tscn must load as PackedScene")
	var hill: Node = (packed as PackedScene).instantiate()
	add_child_autofree(hill)

	var domain: Node = hill.get_node_or_null("DomainCell")
	var sqp: Node = hill.get_node_or_null("DomainCell/SurfaceQueryProvider")
	var tile: Node = hill.get_node_or_null("DomainCell/TerrainTile")
	var player: Node = hill.get_node_or_null("PlayerGreybox")
	var audio: Node = hill.get_node_or_null("M0AudioDirector")
	var pause_menu: Node = hill.get_node_or_null("M0PauseMenu")

	assert_true(domain is DomainCell)
	assert_true(sqp is SurfaceQueryProvider)
	assert_true(tile is TerrainTile)
	assert_true(player is PlayerController)
	assert_true(audio is M0AudioDirector)
	assert_true(pause_menu is M0PauseMenu)
