class_name M1LochMorFullLoopScenario
extends RefCounted

## Deterministic 60 Hz M1.3 Layer 2 end-to-end Loch Mór verification scenario (SPEC.md §6-7, TECH_DESIGN.md §7.2).
## Exports telemetry.json + 6 keyframe 1280x800 PNGs verifying:
##   1. 01_ridge_croft_sightline.png   — Arrival Ridge RIDGE_VISTA (65-70% sky/cliff, zero yaw drift)
##   2. All 3 environmental clues logged via 2-beat Listening Gaze
##   3. 02_threshold_recovery_cairn.png — Unprepared tarn drowning -> <30s (<=10s) recovery, monotonic clue_pulled_under, refunded cord
##   4. 03_croft_parley_hearth.png     — Old Mairi living parley, forage harvest, & 4-step Hearth-Craft mastery
##   5. 04_folio_800p_spread.png       — Quick Bookmark <=25% width & Full Folio Fireside Plan linked by hearth
##   6. 05_surge_promontory_flood.png  — Calling Song -> SURGE_WAVE floods Lower Rim (+0.65m) while Upper Shelf (+1.65m) stays dry
##   7. Lull Waxed Cord -> Glamour Broken -> Shockwave Backlash Evade + forgiveness_tier 3->2 preserving glamour_broken
##   8. 06_resolved_loch_mor.png       — Unbinding Song -> RESOLVED_GLEN + Tier 2 Milestone save

const SCENARIO_ID: StringName = &"m1_loch_mor_full_loop"
const TARGET_SCENE_PATH: String = "res://scenes/domains/loch_mor/loch_mor_domain.tscn"
const RIDGE_LIP_WORLD_POS: Vector3 = Vector3(-120.5, 24.0, -83.0)


enum Beat {
	RIDGE_SIGHTLINE = 0,
	GAZE_CLUE_SHEEP = 1,
	GAZE_CLUE_HOOFPRINTS = 2,
	GAZE_CLUE_STAR_WATER = 3,
	UNPREPARED_DROWNING_RECOVERY = 4,
	CROFT_PARLEY_AND_HEARTH = 5,
	FOLIO_SPREAD_AND_PLAN = 6,
	CALLING_AND_SURGE_PEAK = 7,
	LULL_CORD_AND_SHOCKWAVE_EVADE = 8,
	UNBIND_AND_RESOLVE = 9,
	DONE = 10,
}


var current_beat: Beat = Beat.RIDGE_SIGHTLINE
var beat_ticks: int = 0
var summary: Dictionary = {}

var _ridge_yaw_before_deg: float = 0.0
var _ridge_settled_ticks: int = 0
var _recovery_start_ticks: int = 0
var _saw_recovery_state: bool = false
var _shockwave_evaded_recorded: bool = false
var _tier_after_expiry: int = -1
var _glamour_preserved_on_reentry: bool = false
var _evade_fired_for_shockwave: bool = false
var _cord_applied_in_lull: bool = false
var _reentered_opening_after_surge: bool = false


static func get_keyframe_specs() -> Array[ReplayContract.ReplayKeyframeSpec]:
	return [
		ReplayContract.ReplayKeyframeSpec.new(
			"ridge_croft_sightline",
			"01_ridge_croft_sightline.png",
			"Arrival Ridge RIDGE_VISTA (65-70% sky/cliff, zero yaw drift) framing Old Mairi's warm amber croft window"
		),
		ReplayContract.ReplayKeyframeSpec.new(
			"threshold_recovery_cairn",
			"02_threshold_recovery_cairn.png",
			"Post-drowning Threshold Recovery wake-up at Dry-Stone Cairn (<30s, Chilled/Soaked, clue kept, cord refunded)"
		),
		ReplayContract.ReplayKeyframeSpec.new(
			"croft_parley_hearth",
			"03_croft_parley_hearth.png",
			"Old Mairi's Croft Hearth-Craft station completing Rowan-Ash Waxed Cord"
		),
		ReplayContract.ReplayKeyframeSpec.new(
			"folio_800p_spread",
			"04_folio_800p_spread.png",
			"1280x800 Full Wayfarer's Folio spread with Fireside Plan connected by warm hearth"
		),
		ReplayContract.ReplayKeyframeSpec.new(
			"surge_promontory_flood",
			"05_surge_promontory_flood.png",
			"SURGE_WAVE peak flooding Lower Basalt Rim (+0.65m) while Upper Dry Shelf (+1.65m) stays dry"
		),
		ReplayContract.ReplayKeyframeSpec.new(
			"resolved_loch_mor",
			"06_resolved_loch_mor.png",
			"RESOLVED_GLEN unbound Loch Mór with calm water, cleared star glamour, and grazing sheep"
		),
	]


func reset() -> void:
	current_beat = Beat.RIDGE_SIGHTLINE
	beat_ticks = 0
	summary.clear()
	_ridge_yaw_before_deg = 0.0
	_ridge_settled_ticks = 0
	_recovery_start_ticks = 0
	_saw_recovery_state = false
	_shockwave_evaded_recorded = false
	_tier_after_expiry = -1
	_glamour_preserved_on_reentry = false
	_evade_fired_for_shockwave = false
	_cord_applied_in_lull = false
	_reentered_opening_after_surge = false


func step_beat(world_root: Node3D, player: PlayerController, cam: CameraController) -> M0RidgeAndBogScenario.StepAction:
	var action: M0RidgeAndBogScenario.StepAction = M0RidgeAndBogScenario.StepAction.new()
	var loch: LochMorDomain = world_root as LochMorDomain
	if loch == null:
		action.finished = true
		return action

	match current_beat:
		Beat.RIDGE_SIGHTLINE:
			_step_ridge_sightline(loch, player, cam, action)
		Beat.GAZE_CLUE_SHEEP:
			_step_gaze_clue(
				player, cam,
				Vector3(35.5, 3.28, 14.0),
				Vector3(43.0, 3.85, 14.0),
				&"clue_sheep_line",
				Beat.GAZE_CLUE_HOOFPRINTS
			)
		Beat.GAZE_CLUE_HOOFPRINTS:
			_step_gaze_clue(
				player, cam,
				Vector3(87.5, 1.72, 10.0),
				Vector3(93.5, 0.85, 10.0),
				&"clue_backwards_tracks",
				Beat.GAZE_CLUE_STAR_WATER
			)
		Beat.GAZE_CLUE_STAR_WATER:
			_step_gaze_clue(
				player, cam,
				Vector3(93.5, 0.72, 10.0),
				Vector3(114.0, 0.55, 10.0),
				&"clue_star_water",
				Beat.UNPREPARED_DROWNING_RECOVERY
			)
		Beat.UNPREPARED_DROWNING_RECOVERY:
			_step_unprepared_recovery(loch, player, cam, action)
		Beat.CROFT_PARLEY_AND_HEARTH:
			_step_croft_parley_and_hearth(loch, player, cam, action)
		Beat.FOLIO_SPREAD_AND_PLAN:
			_step_folio_spread(loch, player, cam, action)
		Beat.CALLING_AND_SURGE_PEAK:
			_step_calling_and_surge(loch, player, cam, action)
		Beat.LULL_CORD_AND_SHOCKWAVE_EVADE:
			_step_lull_and_shockwave(loch, player, cam, action)
		Beat.UNBIND_AND_RESOLVE:
			_step_unbind_and_resolve(loch, player, cam, action)
		Beat.DONE:
			InputRouter.set_virtual_move(Vector2.ZERO)
			action.finished = true

	beat_ticks += 1
	return action


func _advance_beat(next_beat: Beat) -> void:
	current_beat = next_beat
	beat_ticks = -1


func _aim_camera_at(cam: CameraController, origin: Vector3, target: Vector3) -> void:
	var delta_v: Vector3 = target - (origin + Vector3(0.0, 1.52, 0.0))
	cam.yaw_rad = atan2(-delta_v.x, -delta_v.z)
	var horiz: float = maxf(0.1, Vector2(delta_v.x, delta_v.z).length())
	cam.pitch_rad = clampf(atan2(delta_v.y, horiz), deg_to_rad(-45.0), deg_to_rad(45.0))


func _step_ridge_sightline(loch: LochMorDomain, player: PlayerController, cam: CameraController, action: M0RidgeAndBogScenario.StepAction) -> void:
	if beat_ticks == 0:
		loch.set_prompt_hud_visible(false)
		# Start just NW of ArrivalRidgeVistaVolume and walk smoothly onto the overlook lip
		player.global_position = Vector3(-133.5, 24.08, -92.5)
		player.velocity = Vector3.ZERO
		var to_croft: Vector3 = LochMorDomain.CROFT_POS - player.global_position
		cam.yaw_rad = atan2(-to_croft.x, -to_croft.z)
		cam.pitch_rad = deg_to_rad(-8.5)
		InputRouter.set_virtual_stride_gear(InputRouter.StrideGear.WALK)
		InputRouter.set_virtual_move(Vector2.ZERO)
		_ridge_settled_ticks = 0
		return

	if beat_ticks < 3:
		return

	if beat_ticks == 3:
		_ridge_yaw_before_deg = rad_to_deg(cam.get_movement_yaw())
		InputRouter.set_virtual_move(Vector2(0.0, -1.0))

	if player.global_position.x < -123.2 and _ridge_settled_ticks == 0 and beat_ticks < 220:
		return

	InputRouter.set_virtual_move(Vector2.ZERO)
	_ridge_settled_ticks += 1

	if _ridge_settled_ticks == 65:
		var yaw_after: float = rad_to_deg(cam.get_movement_yaw())
		summary["ridge_camera_state"] = String(cam.get_active_state())
		summary["ridge_yaw_drift_deg"] = snappedf(absf(yaw_after - _ridge_yaw_before_deg), 0.001)
		action.capture_filename = "01_ridge_croft_sightline.png"
		action.capture_label = "ridge_croft_sightline"
		action.is_ridge_capture = true
		_advance_beat(Beat.GAZE_CLUE_SHEEP)


func _step_gaze_clue(
	player: PlayerController,
	cam: CameraController,
	stand_pos: Vector3,
	look_target: Vector3,
	clue_id: StringName,
	next_beat: Beat
) -> void:
	if beat_ticks == 0:
		InputRouter.process_action_state(&"listening_gaze", false)
		InputRouter.set_virtual_move(Vector2.ZERO)
		player.global_position = stand_pos
		player.velocity = Vector3.ZERO
		_aim_camera_at(cam, stand_pos, look_target)
		return

	if beat_ticks == 8:
		InputRouter.process_action_state(&"listening_gaze", true)

	if WorldState.has_clue(clue_id) or beat_ticks >= 108:
		InputRouter.process_action_state(&"listening_gaze", false)
		summary["clue_%s_logged" % String(clue_id)] = WorldState.has_clue(clue_id)
		if next_beat == Beat.UNPREPARED_DROWNING_RECOVERY:
			summary["all_three_clues_logged"] = (
				WorldState.has_clue(&"clue_sheep_line")
				and WorldState.has_clue(&"clue_backwards_tracks")
				and WorldState.has_clue(&"clue_star_water")
			)
		_advance_beat(next_beat)


func _step_unprepared_recovery(loch: LochMorDomain, player: PlayerController, cam: CameraController, action: M0RidgeAndBogScenario.StepAction) -> void:
	if beat_ticks == 0:
		# Stamp cairn and simulate having spent 1 Waxed Cord in loch_mor before drowning
		var _st: bool = SaveCoordinator.stamp_threshold_cairn(LochMorDomain.DOMAIN_ID, LochMorDomain.CAIRN_ID)
		var _add: int = WorldState.add_item(&"rowan_ash_waxed_cord", 1)
		var _spent: bool = WorldState.consume_item(&"rowan_ash_waxed_cord", 1)
		WorldState.record_spent_rite_item(LochMorDomain.DOMAIN_ID, &"rowan_ash_waxed_cord", 1)
		# Place player in the lethal tarn beyond the 1.75 m mire margin
		player.global_position = Vector3(101.5, -0.65, 10.0)
		player.velocity = Vector3.ZERO
		cam.yaw_rad = -PI * 0.5
		cam.pitch_rad = deg_to_rad(-10.0)
		_saw_recovery_state = false
		_recovery_start_ticks = 0
		return

	var fsm: MythEncounterFSM = loch.kelpie_controller.fsm
	if fsm.current_state == MythEncounterFSM.STATE_THRESHOLD_RECOVERY and not _saw_recovery_state:
		_saw_recovery_state = true
		_recovery_start_ticks = beat_ticks

	if _saw_recovery_state and fsm.current_state == MythEncounterFSM.STATE_DORMANT_INVESTIGATION:
		var measured_sec: float = float(beat_ticks - _recovery_start_ticks) / 60.0
		summary["threshold_recovery_sec"] = snappedf(maxf(fsm.last_recovery_duration_sec, measured_sec), 0.01)
		summary["failure_clue_kept"] = WorldState.has_clue(&"clue_pulled_under")
		summary["recovery_chilled_active"] = WorldState.is_chilled_soaked
		summary["recovery_cord_refunded"] = WorldState.get_item_count(&"rowan_ash_waxed_cord") >= 1
		# Remove the test cord before actual Hearth-Craft beat so crafting starts cleanly
		var _rm: bool = WorldState.consume_item(&"rowan_ash_waxed_cord", WorldState.get_item_count(&"rowan_ash_waxed_cord"))
		action.capture_filename = "02_threshold_recovery_cairn.png"
		action.capture_label = "threshold_recovery_cairn"
		_advance_beat(Beat.CROFT_PARLEY_AND_HEARTH)
	elif beat_ticks >= 700:
		summary["threshold_recovery_sec"] = 99.0
		summary["failure_clue_kept"] = WorldState.has_clue(&"clue_pulled_under")
		summary["recovery_chilled_active"] = WorldState.is_chilled_soaked
		summary["recovery_cord_refunded"] = false
		action.capture_filename = "02_threshold_recovery_cairn.png"
		action.capture_label = "threshold_recovery_cairn"
		_advance_beat(Beat.CROFT_PARLEY_AND_HEARTH)


func _step_croft_parley_and_hearth(loch: LochMorDomain, player: PlayerController, cam: CameraController, action: M0RidgeAndBogScenario.StepAction) -> void:
	if beat_ticks == 0:
		# Move into Old Mairi's Croft interior
		player.global_position = Vector3(-11.2, 8.05, -7.2)
		player.velocity = Vector3.ZERO
		_aim_camera_at(cam, player.global_position, loch.hearth_anchor.global_position)
		return

	if beat_ticks == 10:
		# Run through Old Mairi's Living Parley beats to receive Songs, Recipe, Tallow & Braided Hemp
		loch.parley_controller.start_parley(loch.old_mairi_rig.global_position)
		var _c0: bool = loch.parley_controller.select_choice(0)
		var _c1: bool = loch.parley_controller.select_choice(0)
		var _c2: bool = loch.parley_controller.select_choice(0)

		# Harvest 1 Highland Rowan Bark + 1 Shoreline Bog-Salt from the domain's ForageNodes
		for fnode: ForageNode in loch.get_forage_nodes():
			if fnode.ingredient_id == &"ing_rowan_bark" and WorldState.get_item_count(&"ing_rowan_bark") < 1:
				var _h1: bool = fnode.harvest()
			elif fnode.ingredient_id == &"ing_bog_salt" and WorldState.get_item_count(&"ing_bog_salt") < 1:
				var _h2: bool = fnode.harvest()

		# Seat at hearth (clears Chilled/Soaked!) and craft Rowan-Ash Waxed Cord by hand
		loch.hearth_station.seat_at_hearth(&"recipe_rowan_ash_cord")
		var _s0: bool = loch.hearth_station.add_ingredient(&"ing_mutton_tallow")
		loch.hearth_station.pump_bellows()
		loch.hearth_station.pump_bellows()
		loch.hearth_station.pump_bellows()
		var _s1: bool = loch.hearth_station.add_ingredient(&"ing_rowan_bark")
		var _s2: bool = loch.hearth_station.add_ingredient(&"ing_bog_salt")
		var _s3: bool = loch.hearth_station.add_ingredient(&"ing_braided_hemp")
		summary["hearth_craft_mastered"] = WorldState.is_recipe_mastered(&"recipe_rowan_ash_cord")
		summary["hearth_cleared_chilled"] = not WorldState.is_chilled_soaked
		return

	if beat_ticks == 22:
		action.capture_filename = "03_croft_parley_hearth.png"
		action.capture_label = "croft_parley_hearth"
		_advance_beat(Beat.FOLIO_SPREAD_AND_PLAN)


func _step_folio_spread(loch: LochMorDomain, _player: PlayerController, _cam: CameraController, action: M0RidgeAndBogScenario.StepAction) -> void:
	if beat_ticks == 0:
		loch.hearth_station.leave_hearth()
		loch.folio_controller.set_hearth_state(true)
		InputRouter.set_folio_quick_open(true)
		loch.folio_controller.refresh_from_world_state()
		return

	if beat_ticks == 8:
		var vp_w: float = loch.get_viewport().get_visible_rect().size.x
		var qb_w: float = loch.folio_controller.quick_bookmark.size.x
		summary["quick_bookmark_width_ratio"] = snappedf(qb_w / maxf(1.0, vp_w), 0.001)

		# Open Full Folio Spread at hearth and link Fireside Plan
		InputRouter.set_folio_full_open(true)
		WorldState.set_bookmarked_clue(&"clue_pulled_under")
		WorldState.set_belt_tool(&"rowan_ash_waxed_cord")
		WorldState.set_active_song(&"motif_loch_mor_unbinding")
		loch.folio_controller.refresh_from_world_state()
		summary["fireside_plan_linked"] = loch.folio_controller.full_spread.is_fireside_plan_linked
		return

	if beat_ticks == 20:
		action.capture_filename = "04_folio_800p_spread.png"
		action.capture_label = "folio_800p_spread"
		_advance_beat(Beat.CALLING_AND_SURGE_PEAK)


func _step_calling_and_surge(loch: LochMorDomain, player: PlayerController, cam: CameraController, action: M0RidgeAndBogScenario.StepAction) -> void:
	if beat_ticks == 0:
		InputRouter.set_folio_full_open(false)
		InputRouter.set_folio_quick_open(false)
		loch.folio_controller.set_hearth_state(false)
		# Stand on dry Upper Shelf overlooking Lower Basalt Rim (+0.65m) and Tarn
		player.global_position = Vector3(84.0, 1.72, 10.0)
		player.velocity = Vector3.ZERO
		_aim_camera_at(cam, player.global_position, Vector3(110.0, 0.8, 10.0))
		return

	if beat_ticks == 10:
		# Trigger Calling Song while braced on dry basalt -> CALLING_RITE -> SURGE_WAVE
		EventBus.motif_matched.emit(&"motif_loch_mor_calling")
		return

	var fsm: MythEncounterFSM = loch.kelpie_controller.fsm
	if fsm.current_state == MythEncounterFSM.STATE_SURGE_WAVE and fsm.surge_water_y >= 1.05:
		var lower_q: SurfaceQueryResult = loch.surface_provider.query_foot_surface(Vector3(93.5, 0.65, 10.0))
		var upper_q: SurfaceQueryResult = loch.surface_provider.query_foot_surface(Vector3(84.0, 1.65, 10.0))
		summary["lower_rim_surface_at_peak"] = String(lower_q.surface_id)
		summary["upper_shelf_surface_at_peak"] = String(upper_q.surface_id)
		summary["surge_peak_water_y"] = snappedf(fsm.surge_water_y, 0.01)
		action.capture_filename = "05_surge_promontory_flood.png"
		action.capture_label = "surge_promontory_flood"
		_advance_beat(Beat.LULL_CORD_AND_SHOCKWAVE_EVADE)
	elif beat_ticks >= 900:
		summary["lower_rim_surface_at_peak"] = "TIMEOUT"
		summary["upper_shelf_surface_at_peak"] = "TIMEOUT"
		action.capture_filename = "05_surge_promontory_flood.png"
		action.capture_label = "surge_promontory_flood"
		_advance_beat(Beat.LULL_CORD_AND_SHOCKWAVE_EVADE)


func _step_lull_and_shockwave(loch: LochMorDomain, player: PlayerController, cam: CameraController, _action: M0RidgeAndBogScenario.StepAction) -> void:
	var fsm: MythEncounterFSM = loch.kelpie_controller.fsm

	if beat_ticks == 0:
		_cord_applied_in_lull = false
		_evade_fired_for_shockwave = false
		_reentered_opening_after_surge = false
		return

	# Wait for LULL_APPROACH, step onto Lower Basalt Rim (<= 6.5m from Kelpie) and apply Rowan-Ash Waxed Cord
	if not _cord_applied_in_lull and fsm.current_state == MythEncounterFSM.STATE_LULL_APPROACH:
		player.global_position = Vector3(93.5, 0.72, 10.0)
		player.velocity = Vector3.ZERO
		_aim_camera_at(cam, player.global_position, loch.kelpie_controller.lull_approach_world_pos)
		var applied: bool = loch.tool_applicator.attempt_apply_from_position(player.global_position)
		if applied:
			_cord_applied_in_lull = true
			summary["cord_applied_in_lull"] = true
			# Step back up to Upper Dry Shelf to endure the Shockwave Backlash cleanly
			player.global_position = Vector3(84.0, 1.72, 10.0)
			player.velocity = Vector3.ZERO
		return

	# Allow first GLAMOUR_BROKEN_OPENING (tier 3) to expire -> Shockwave Backlash telegraph (1.15s) -> Evade!
	if _cord_applied_in_lull and fsm.is_shockwave_telegraphing:
		_tier_after_expiry = fsm.forgiveness_tier
		if not _evade_fired_for_shockwave and fsm.shockwave_remaining_sec <= 0.14:
			_evade_fired_for_shockwave = true
			if player.vitality != null:
				player.vitality.set_evade_invulnerable(0.25)
			_shockwave_evaded_recorded = true
		return

	# After shockwave resolves -> SURGE_WAVE -> re-enters GLAMOUR_BROKEN_OPENING directly keeping glamour_broken!
	if _evade_fired_for_shockwave and fsm.current_state == MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING and not fsm.is_shockwave_telegraphing:
		_reentered_opening_after_surge = true
		_glamour_preserved_on_reentry = fsm.glamour_broken
		summary["forgiveness_tier_after_expiry"] = _tier_after_expiry
		summary["shockwave_evaded"] = _shockwave_evaded_recorded
		summary["glamour_preserved_after_backlash"] = _glamour_preserved_on_reentry
		_advance_beat(Beat.UNBIND_AND_RESOLVE)
	elif beat_ticks >= 2200:
		summary["forgiveness_tier_after_expiry"] = _tier_after_expiry
		summary["shockwave_evaded"] = _shockwave_evaded_recorded
		summary["glamour_preserved_after_backlash"] = false
		_advance_beat(Beat.UNBIND_AND_RESOLVE)


func _step_unbind_and_resolve(loch: LochMorDomain, player: PlayerController, cam: CameraController, action: M0RidgeAndBogScenario.StepAction) -> void:
	if beat_ticks == 0:
		player.global_position = Vector3(84.0, 1.72, 10.0)
		player.velocity = Vector3.ZERO
		_aim_camera_at(cam, player.global_position, Vector3(114.0, 0.8, 10.0))
		EventBus.motif_matched.emit(&"motif_loch_mor_unbinding")
		return

	if beat_ticks == 30:
		var milestone_path: String = SaveCoordinator.get_milestone_save_path("loch_mor_resolved")
		summary["domain_resolved"] = WorldState.is_domain_resolved(LochMorDomain.DOMAIN_ID)
		summary["resolved_state"] = String(loch.kelpie_controller.fsm.current_state)
		summary["resolved_milestone_saved"] = FileAccess.file_exists(milestone_path)
		action.capture_filename = "06_resolved_loch_mor.png"
		action.capture_label = "resolved_loch_mor"
		_advance_beat(Beat.DONE)
