extends GutTest

const BANNED_DEV_JARGON: Array[String] = [
	"Last Dry Cairn",
	"Amber Light",
	"Hearth Rite Ribbon",
]

var _notif_kickers: Array[String] = []
var _notif_bodies: Array[String] = []
var _started_recipes: Array[StringName] = []
var _step_indices: Array[int] = []
var _step_whispers: Array[String] = []
var _ruined_reasons: Array[String] = []
var _ruined_consumed_counts: Array[int] = []
var _completed_output_ids: Array[StringName] = []
var _completed_swift_flags: Array[bool] = []
var _tool_succeeded_flags: Array[bool] = []
var _parley_started_ids: Array[StringName] = []
var _parley_ended_ids: Array[StringName] = []
var _open_craft_count: int = 0


func before_each() -> void:
	WorldState.reset_for_test()
	InputRouter.reset_for_test()
	_notif_kickers.clear()
	_notif_bodies.clear()
	_started_recipes.clear()
	_step_indices.clear()
	_step_whispers.clear()
	_ruined_reasons.clear()
	_ruined_consumed_counts.clear()
	_completed_output_ids.clear()
	_completed_swift_flags.clear()
	_tool_succeeded_flags.clear()
	_parley_started_ids.clear()
	_parley_ended_ids.clear()
	_open_craft_count = 0

	var _e1: int = EventBus.folio_notification_requested.connect(_on_folio_notif)
	var _e2: int = EventBus.hearth_craft_started.connect(_on_craft_started)
	var _e3: int = EventBus.hearth_craft_step_completed.connect(_on_craft_step_completed)
	var _e4: int = EventBus.hearth_craft_ruined.connect(_on_craft_ruined)
	var _e5: int = EventBus.hearth_craft_completed.connect(_on_craft_completed)
	var _e6: int = EventBus.guided_tool_applied.connect(_on_guided_tool_applied)
	var _e7: int = EventBus.parley_started.connect(_on_parley_started)
	var _e8: int = EventBus.parley_ended.connect(_on_parley_ended)


func after_each() -> void:
	if EventBus.folio_notification_requested.is_connected(_on_folio_notif):
		EventBus.folio_notification_requested.disconnect(_on_folio_notif)
	if EventBus.hearth_craft_started.is_connected(_on_craft_started):
		EventBus.hearth_craft_started.disconnect(_on_craft_started)
	if EventBus.hearth_craft_step_completed.is_connected(_on_craft_step_completed):
		EventBus.hearth_craft_step_completed.disconnect(_on_craft_step_completed)
	if EventBus.hearth_craft_ruined.is_connected(_on_craft_ruined):
		EventBus.hearth_craft_ruined.disconnect(_on_craft_ruined)
	if EventBus.hearth_craft_completed.is_connected(_on_craft_completed):
		EventBus.hearth_craft_completed.disconnect(_on_craft_completed)
	if EventBus.guided_tool_applied.is_connected(_on_guided_tool_applied):
		EventBus.guided_tool_applied.disconnect(_on_guided_tool_applied)
	if EventBus.parley_started.is_connected(_on_parley_started):
		EventBus.parley_started.disconnect(_on_parley_started)
	if EventBus.parley_ended.is_connected(_on_parley_ended):
		EventBus.parley_ended.disconnect(_on_parley_ended)
	WorldState.reset_for_test()
	InputRouter.reset_for_test()


func _on_folio_notif(kicker: String, body: String) -> void:
	_notif_kickers.append(kicker)
	_notif_bodies.append(body)


func _on_craft_started(recipe_id: StringName) -> void:
	_started_recipes.append(recipe_id)


func _on_craft_step_completed(_recipe_id: StringName, step_index: int, whisper: String) -> void:
	_step_indices.append(step_index)
	_step_whispers.append(whisper)


func _on_craft_ruined(_recipe_id: StringName, reason: String, consumed_items: Array[StringName]) -> void:
	_ruined_reasons.append(reason)
	_ruined_consumed_counts.append(consumed_items.size())


func _on_craft_completed(_recipe_id: StringName, output_item_id: StringName, used_swift_craft: bool) -> void:
	_completed_output_ids.append(output_item_id)
	_completed_swift_flags.append(used_swift_craft)


func _on_guided_tool_applied(_item_id: StringName, _target_id: StringName, succeeded: bool) -> void:
	_tool_succeeded_flags.append(succeeded)


func _on_parley_started(speaker_id: StringName) -> void:
	_parley_started_ids.append(speaker_id)


func _on_parley_ended(speaker_id: StringName) -> void:
	_parley_ended_ids.append(speaker_id)


func _on_open_craft_requested() -> void:
	_open_craft_count += 1


func _stock_satchel(tallow: int = 2, rowan: int = 2, salt: int = 2, hemp: int = 1) -> void:
	if tallow > 0:
		var _a: int = WorldState.add_item(&"ing_mutton_tallow", tallow)
	if rowan > 0:
		var _b: int = WorldState.add_item(&"ing_rowan_bark", rowan)
	if salt > 0:
		var _c: int = WorldState.add_item(&"ing_bog_salt", salt)
	if hemp > 0:
		var _d: int = WorldState.add_item(&"ing_braided_hemp", hemp)


func _assert_no_banned_jargon(text: String, ctx: String) -> void:
	var lowered: String = text.to_lower()
	for banned: String in BANNED_DEV_JARGON:
		assert_false(
			lowered.contains(banned.to_lower()),
			"Banned dev jargon '%s' leaked in %s: %s" % [banned, ctx, text]
		)


func _find_progress_bars(node: Node) -> Array[ProgressBar]:
	var found: Array[ProgressBar] = []
	if node is ProgressBar:
		found.append(node as ProgressBar)
	for child: Node in node.get_children():
		found.append_array(_find_progress_bars(child))
	return found


func _assert_labels_jargon_free(node: Node, ctx: String) -> void:
	if node is Label:
		var lbl: Label = node as Label
		_assert_no_banned_jargon(lbl.text, ctx + "." + lbl.name)
	elif node is Button:
		var btn: Button = node as Button
		_assert_no_banned_jargon(btn.text, ctx + "." + btn.name)
	for child: Node in node.get_children():
		_assert_labels_jargon_free(child, ctx)


func test_hearth_seating_clears_chilled_restores_vitality_and_has_no_heat_bars() -> void:
	var station: HearthCraftStation = HearthCraftStation.new()
	add_child_autofree(station)

	assert_eq(station.ingredients_by_id.size(), 4, "Station must load all 4 craft ingredients")
	assert_true(station.recipes_by_id.has(&"recipe_rowan_ash_cord"), "Station must load Rowan-Ash Waxed Cord recipe")

	WorldState.set_chilled_soaked(true)
	WorldState.vitality_hits = 1
	assert_true(WorldState.is_chilled_soaked)
	assert_eq(WorldState.vitality_hits, 1)

	station.seat_at_hearth(&"recipe_rowan_ash_cord")

	assert_true(station.is_seated)
	assert_true(WorldState.is_at_hearth)
	assert_false(WorldState.is_chilled_soaked, "Seating at hearth must clear Chilled/Soaked")
	assert_eq(WorldState.vitality_hits, WorldState.difficulty_config.max_vitality_hits, "Seating at hearth must restore full vitality")
	assert_eq(_started_recipes.size(), 1)
	assert_eq(_started_recipes[0], &"recipe_rowan_ash_cord")

	var overlay: CanvasLayer = station.get_overlay_canvas_layer()
	assert_not_null(overlay)
	assert_true(overlay.visible)
	assert_eq(_find_progress_bars(overlay).size(), 0, "Zero floating UI heat progress bars permitted")
	_assert_labels_jargon_free(overlay, "HearthCraftOverlay")

	var bellows_btn: Button = overlay.find_child("PumpBellowsButton", true, false) as Button
	var scrub_btn: Button = overlay.find_child("ScrubPotButton", true, false) as Button
	var leave_btn: Button = overlay.find_child("LeaveHearthButton", true, false) as Button
	assert_not_null(bellows_btn)
	assert_not_null(scrub_btn)
	assert_not_null(leave_btn)
	assert_eq(bellows_btn.get_parent(), scrub_btn.get_parent(), "Pot actions should remain grouped together")
	assert_ne(
		leave_btn.get_parent(),
		bellows_btn.get_parent(),
		"Leave Hearth must be spatially separated from active pot craft controls"
	)
	var leave_style: StyleBoxFlat = leave_btn.get_theme_stylebox(&"normal") as StyleBoxFlat
	var bellows_style: StyleBoxFlat = bellows_btn.get_theme_stylebox(&"normal") as StyleBoxFlat
	assert_not_null(leave_style)
	assert_not_null(bellows_style)
	assert_gt(
		leave_style.corner_radius_top_left,
		bellows_style.corner_radius_top_left,
		"Leave Hearth should use distinct pill/ghost design language from squared craft buttons"
	)

	station.leave_hearth()
	assert_false(station.is_seated)
	assert_false(WorldState.is_at_hearth)
	assert_false(overlay.visible)


func test_full_hand_craft_mastery_and_swift_craft_three_second_hold() -> void:
	var station: HearthCraftStation = HearthCraftStation.new()
	add_child_autofree(station)
	_stock_satchel(2, 2, 2, 2)
	station.seat_at_hearth(&"recipe_rowan_ash_cord")

	assert_false(station.can_swift_craft(), "Swift Craft must be locked before hand mastery")
	assert_false(station.step_swift_craft(true, 4.0), "Holding Swift Craft before mastery must not craft")

	# Step 0: Mutton Tallow in cold pot (18.0)
	assert_true(station.add_ingredient(&"ing_mutton_tallow"))
	assert_eq(station.current_step_index, 1)
	assert_eq(_step_indices.size(), 1)
	assert_eq(_step_indices[0], 0)
	assert_eq(station.last_whisper, station.active_recipe.steps[0].crofter_whisper)

	# Pump bellows 3 times: 18 + 48 = 66 (sweet spot 52..84)
	station.pump_bellows()
	station.pump_bellows()
	station.pump_bellows()
	assert_almost_eq(station.pot_heat, 66.0, 0.01)
	assert_eq(station.get_pot_visual_state(), &"sweet_spot")

	# Step 1: Rowan Bark in honey-gold sweet spot
	assert_true(station.add_ingredient(&"ing_rowan_bark"))
	assert_eq(station.current_step_index, 2)

	# Step 2: Bog-Salt while warm (>= 45)
	assert_true(station.add_ingredient(&"ing_bog_salt"))
	assert_eq(station.current_step_index, 3)

	# Step 3: Dip Braided Hemp Cord in honey-gold sweet spot
	assert_true(station.add_ingredient(&"ing_braided_hemp"))
	assert_true(station.is_completed)
	assert_false(station.is_ruined)

	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 1)
	assert_eq(WorldState.equipped_belt_item_id, &"rowan_ash_waxed_cord", "Should auto-equip crafted belt tool when belt is empty")
	assert_true(WorldState.is_recipe_mastered(&"recipe_rowan_ash_cord"))
	assert_eq(WorldState.get_item_count(&"ing_mutton_tallow"), 1)
	assert_eq(WorldState.get_item_count(&"ing_rowan_bark"), 1)
	assert_eq(WorldState.get_item_count(&"ing_bog_salt"), 1)
	assert_eq(WorldState.get_item_count(&"ing_braided_hemp"), 1)

	assert_eq(_completed_output_ids.size(), 1)
	assert_eq(_completed_output_ids[0], &"rowan_ash_waxed_cord")
	assert_false(_completed_swift_flags[0])
	assert_eq(_notif_kickers.size(), 1)
	assert_eq(_notif_kickers[0], "Belt Tool Crafted")
	assert_true(_notif_bodies[0].contains("Swift Craft Unlocked"))

	# Scrub pot and test Swift Craft 3.0s hold
	station.scrub_pot()
	assert_false(station.is_completed)
	assert_eq(station.current_step_index, 0)
	assert_true(station.can_swift_craft(), "Mastered recipe with ingredients should allow Swift Craft")

	# Partial hold then release resets elapsed timer without crafting
	assert_false(station.step_swift_craft(true, 1.5))
	assert_almost_eq(station.swift_craft_hold_elapsed, 1.5, 0.01)
	assert_false(station.step_swift_craft(false, 0.1))
	assert_almost_eq(station.swift_craft_hold_elapsed, 0.0, 0.001)
	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 1)

	# Full 3.0s hold completes Swift Craft
	assert_false(station.step_swift_craft(true, 1.5))
	assert_false(station.step_swift_craft(true, 1.4))
	assert_true(station.step_swift_craft(true, 0.2))
	assert_true(station.is_completed)
	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 2)
	assert_eq(WorldState.get_item_count(&"ing_mutton_tallow"), 0)
	assert_eq(WorldState.get_item_count(&"ing_braided_hemp"), 0)
	assert_eq(_completed_swift_flags.size(), 2)
	assert_true(_completed_swift_flags[1])


func test_wrong_order_cold_wax_and_scorch_consume_only_common_ingredients_never_hemp() -> void:
	var station: HearthCraftStation = HearthCraftStation.new()
	add_child_autofree(station)
	_stock_satchel(3, 3, 3, 1)
	station.seat_at_hearth(&"recipe_rowan_ash_cord")

	# 1) Wrong order with non-common Braided Hemp on empty pot -> ruins batch, NEVER consumes hemp
	assert_false(station.add_ingredient(&"ing_braided_hemp"))
	assert_true(station.is_ruined)
	assert_eq(station.ruin_cause, &"wrong_order")
	assert_eq(WorldState.get_item_count(&"ing_braided_hemp"), 1, "Braided hemp must NEVER be consumed on ruin")
	assert_eq(WorldState.get_item_count(&"ing_mutton_tallow"), 3)
	assert_eq(_ruined_consumed_counts.size(), 1)
	assert_eq(_ruined_consumed_counts[0], 0)

	# 2) Cold-wax failure on Step 1 (Tallow added, then Rowan added at 18.0 < 52.0)
	station.scrub_pot()
	assert_true(station.add_ingredient(&"ing_mutton_tallow"))
	assert_false(station.add_ingredient(&"ing_rowan_bark"))
	assert_true(station.is_ruined)
	assert_eq(station.ruin_cause, &"cold")
	assert_eq(WorldState.get_item_count(&"ing_mutton_tallow"), 2, "Used common tallow must be consumed on cold-wax ruin")
	assert_eq(WorldState.get_item_count(&"ing_rowan_bark"), 2, "Attempted common rowan must be consumed on cold-wax ruin")
	assert_eq(WorldState.get_item_count(&"ing_bog_salt"), 3, "Unused bog-salt must not be consumed")
	assert_eq(WorldState.get_item_count(&"ing_braided_hemp"), 1, "Braided hemp must stay intact")
	assert_eq(_ruined_consumed_counts[1], 2)

	# 3) Cold-wax failure on final Step 3 with Braided Hemp -> consumes common tallow/rowan/salt, NEVER hemp
	station.scrub_pot()
	assert_true(station.add_ingredient(&"ing_mutton_tallow"))
	station.pump_bellows()
	station.pump_bellows()
	station.pump_bellows() # 66.0
	assert_true(station.add_ingredient(&"ing_rowan_bark"))
	assert_true(station.add_ingredient(&"ing_bog_salt"))
	# Cool pot below 52.0 using step_heat (66 - 5.5 * 4.0 = 44.0)
	station.step_heat(4.0)
	assert_almost_eq(station.pot_heat, 44.0, 0.01)
	assert_false(station.add_ingredient(&"ing_braided_hemp"))
	assert_true(station.is_ruined)
	assert_eq(WorldState.get_item_count(&"ing_mutton_tallow"), 1)
	assert_eq(WorldState.get_item_count(&"ing_rowan_bark"), 1)
	assert_eq(WorldState.get_item_count(&"ing_bog_salt"), 2)
	assert_eq(WorldState.get_item_count(&"ing_braided_hemp"), 1, "Braided hemp must NEVER be consumed on cold dip ruin")
	assert_eq(_ruined_consumed_counts[2], 3)

	# 4) Scorch >= 92.0 via bellows ruins batch and consumes ONLY common ingredients in batch
	station.scrub_pot()
	assert_true(station.add_ingredient(&"ing_mutton_tallow"))
	# 18 + 5 * 16 = 98 >= 92
	for _i: int in range(5):
		station.pump_bellows()
	assert_true(station.is_ruined, "Pumping embers >= 92 with ingredients in pot must scorch and ruin")
	assert_eq(station.ruin_cause, &"scorch")
	assert_eq(WorldState.get_item_count(&"ing_mutton_tallow"), 0)
	assert_eq(WorldState.get_item_count(&"ing_rowan_bark"), 1)
	assert_eq(WorldState.get_item_count(&"ing_braided_hemp"), 1)
	assert_eq(_ruined_consumed_counts[3], 1)


func test_missing_ingredient_rejects_without_ruining_batch() -> void:
	var station: HearthCraftStation = HearthCraftStation.new()
	add_child_autofree(station)
	_stock_satchel(1, 0, 0, 0)
	station.seat_at_hearth(&"recipe_rowan_ash_cord")

	assert_true(station.add_ingredient(&"ing_mutton_tallow"))
	assert_false(station.add_ingredient(&"ing_rowan_bark"), "Zero-count ingredient must be rejected")
	assert_false(station.is_ruined, "Missing ingredient must NOT ruin the active batch")
	assert_eq(station.current_step_index, 1)


func test_guided_tool_applicator_proximity_window_recoverability_and_swallow_guard() -> void:
	var applicator: GuidedToolApplicator = GuidedToolApplicator.new()
	add_child_autofree(applicator)
	var player: Node3D = Node3D.new()
	add_child_autofree(player)
	applicator.set_player_node(player)

	var _added: int = WorldState.add_item(&"rowan_ash_waxed_cord", 1)
	WorldState.set_belt_tool(&"rowan_ash_waxed_cord")
	applicator.register_target(
		&"kelpie_loch_mor",
		Vector3(10.0, 0.0, 0.0),
		&"rowan_ash_waxed_cord",
		&"loch_mor",
		true,
		6.5
	)

	# 1) Out of range (7.5 m > 6.5 m) -> harmless recoil, item NOT consumed
	assert_false(applicator.attempt_apply_from_position(Vector3(2.5, 0.0, 0.0)))
	assert_true(applicator.last_recoil_triggered)
	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 1)
	assert_eq(_tool_succeeded_flags.size(), 1)
	assert_false(_tool_succeeded_flags[0])

	# 2) Window closed inside range -> harmless recoil, item NOT consumed
	applicator.set_target_window_open(false)
	assert_false(applicator.attempt_apply_from_position(Vector3(5.0, 0.0, 0.0)))
	assert_true(applicator.last_recoil_triggered)
	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 1)

	# 3) Wrong equipped tool -> harmless recoil, item NOT consumed
	applicator.set_target_window_open(true)
	WorldState.set_belt_tool(&"other_tool")
	assert_false(applicator.attempt_apply_from_position(Vector3(5.0, 0.0, 0.0)))
	assert_true(applicator.last_recoil_triggered)
	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 1)

	# 4) Release-safety swallow latch blocks tool application completely
	WorldState.set_belt_tool(&"rowan_ash_waxed_cord")
	player.global_position = Vector3(5.0, 0.0, 0.0)
	InputRouter.process_action_state(&"instrument_ready", true)
	InputRouter.process_action_state(&"primary_action_rt", true)
	InputRouter.process_action_state(&"instrument_ready", false)
	assert_true(InputRouter.is_tool_swallowed(), "Exiting instrument while RT held must swallow tool input")
	var events_before_swallow: int = _tool_succeeded_flags.size()
	EventBus.tool_apply_triggered.emit()
	assert_false(applicator.attempt_apply_from_position(Vector3(5.0, 0.0, 0.0)))
	assert_eq(_tool_succeeded_flags.size(), events_before_swallow, "Swallowed input must not emit guided_tool_applied")
	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 1)

	# Release RT and clear exit grace window
	InputRouter.process_action_state(&"primary_action_rt", false)
	InputRouter.step_timers(0.2)
	assert_false(InputRouter.is_tool_swallowed())

	# 5) Valid hit at exact 6.5 m boundary -> consumes 1, records spent rite item, emits true
	assert_true(applicator.attempt_apply_from_position(Vector3(3.5, 0.0, 0.0)))
	assert_false(applicator.last_recoil_triggered)
	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 0)
	assert_true(_tool_succeeded_flags[_tool_succeeded_flags.size() - 1])

	# Verify spent rite item was recorded so Threshold Recovery refunds it cleanly
	var refunded: Dictionary = WorldState.refund_spent_rite_items(&"loch_mor")
	assert_true(refunded.has(&"rowan_ash_waxed_cord"))
	assert_eq(WorldState.get_item_count(&"rowan_ash_waxed_cord"), 1)


func test_crofter_parley_beats_grants_idempotency_camera_and_breathing_sway() -> void:
	var cam: CameraController = CameraController.new()
	cam.enable_horizon_probes = false
	add_child_autofree(cam)

	var rig: Node3D = Node3D.new()
	rig.position = Vector3(2.0, 0.0, -3.0)
	var torso: Node3D = Node3D.new()
	torso.name = "Torso"
	torso.position = Vector3(0.0, 1.0, 0.0)
	var head: Node3D = Node3D.new()
	head.name = "Head"
	var stir_arm: Node3D = Node3D.new()
	stir_arm.name = "StirArm"
	rig.add_child(torso)
	rig.add_child(head)
	rig.add_child(stir_arm)
	add_child_autofree(rig)

	var parley: CrofterParleyController = CrofterParleyController.new()
	add_child_autofree(parley)
	parley.set_camera_controller(cam)
	parley.set_crofter_rig(rig)
	var _ec: int = parley.open_craft_requested.connect(_on_open_craft_requested)

	# Start parley -> activates Contest_Parley camera and emits parley_started
	parley.start_parley(rig.global_position)
	cam.step_camera(0.016)
	assert_true(parley.is_parley_active)
	assert_eq(cam.get_active_state(), CameraRigMath.STATE_CONTEST_PARLEY)
	assert_eq(_parley_started_ids.size(), 1)
	assert_eq(_parley_started_ids[0], &"old_mairi")
	_assert_no_banned_jargon(parley.get_current_beat_text(), "parley_beat_0")
	_assert_labels_jargon_free(parley.get_bubble_canvas_layer(), "CrofterParleyBubble")

	# Beat 0 -> Beat 1
	assert_true(parley.select_choice(0))
	assert_eq(parley.current_beat_index, 1)
	_assert_no_banned_jargon(parley.get_current_beat_text(), "parley_beat_1")

	# Beat 1 -> Beat 2: unlocks both motifs, sets active song, unlocks recipe, emits Book Updated & Recipe Added
	assert_true(parley.select_choice(0))
	assert_eq(parley.current_beat_index, 2)
	_assert_no_banned_jargon(parley.get_current_beat_text(), "parley_beat_2")
	assert_true(WorldState.has_motif(&"motif_loch_mor_calling"))
	assert_true(WorldState.has_motif(&"motif_loch_mor_unbinding"))
	assert_eq(WorldState.active_song_id, &"motif_loch_mor_calling")
	assert_true(WorldState.has_recipe(&"recipe_rowan_ash_cord"))
	assert_eq(_notif_kickers.size(), 2)
	assert_eq(_notif_kickers[0], "Book Updated")
	assert_eq(_notif_kickers[1], "Recipe Added")

	# Beat 2 -> Step to Hearthstone: grants tallow (+2) & hemp (+1), Satchel Updated, ends parley, releases Contest_Parley, emits open_craft_requested
	assert_true(parley.select_choice(0))
	assert_false(parley.is_parley_active)
	assert_eq(WorldState.get_item_count(&"ing_mutton_tallow"), 2)
	assert_eq(WorldState.get_item_count(&"ing_braided_hemp"), 1)
	assert_eq(_notif_kickers.size(), 3)
	assert_eq(_notif_kickers[2], "Satchel Updated")
	assert_eq(_parley_ended_ids.size(), 1)
	assert_eq(_parley_ended_ids[0], &"old_mairi")
	assert_eq(_open_craft_count, 1)

	cam.step_camera(0.016)
	assert_ne(cam.get_active_state(), CameraRigMath.STATE_CONTEST_PARLEY, "Ending parley must release Contest_Parley camera")

	# Replay parley -> satchel grant must be idempotent (no infinite item spam)
	parley.start_parley(rig.global_position)
	assert_true(parley.select_choice(1))
	assert_true(parley.select_choice(0))
	assert_true(parley.select_choice(0))
	assert_eq(WorldState.get_item_count(&"ing_mutton_tallow"), 2, "Replaying parley must not duplicate tallow grant")
	assert_eq(WorldState.get_item_count(&"ing_braided_hemp"), 1, "Replaying parley must not duplicate hemp grant")
	assert_eq(_open_craft_count, 2)

	# Breathing camera sway bounds (~0.015 m translation, ~0.4 deg rotation)
	var max_trans: float = 0.0
	var max_rot_deg: float = 0.0
	for step_i: int in range(100):
		var t: float = float(step_i) * 0.1
		var offset: Dictionary = parley.compute_breathing_camera_offset(t)
		var trans_v: Variant = offset["translation"]
		var rot_v: Variant = offset["rotation_deg"]
		assert_true(trans_v is Vector3)
		assert_true(rot_v is Vector3)
		var trans: Vector3 = trans_v
		var rot_deg: Vector3 = rot_v
		max_trans = maxf(max_trans, trans.length())
		max_rot_deg = maxf(max_rot_deg, rot_deg.length())
		assert_lte(trans.length(), 0.01501, "Breathing camera translation must stay within ~0.015 m")
		assert_lte(rot_deg.length(), 0.4001, "Breathing camera rotation must stay within ~0.4 deg")
	assert_gt(max_trans, 0.005, "Breathing camera translation should visibly animate")
	assert_gt(max_rot_deg, 0.10, "Breathing camera rotation should visibly animate")

	# Living rig animation moves torso, head, and stirring arm smoothly without unbounded drift
	parley.step_living_rig(rig, 0.0)
	var torso_y0: float = torso.position.y
	parley.step_living_rig(rig, 2.3)
	assert_gt(torso.position.y, torso_y0, "Torso should lift gently while breathing")
	assert_ne(head.rotation, Vector3.ZERO, "Head should glance subtly toward firelight")
	assert_ne(stir_arm.rotation, Vector3.ZERO, "StirArm should stir continuously")
	parley.step_living_rig(rig, 4.6)
	assert_almost_eq(torso.position.y, 1.0, 0.001, "Torso breathing must return cleanly without drift")
