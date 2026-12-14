class_name M0RidgeAndBogScenario
extends RefCounted

## Deterministic 60 Hz M0 Layer 2 verification scenario (TECH_DESIGN.md §7.2).
## Drives 4 scripted beats strictly via InputRouter virtual inputs on m0_greybox_hill.tscn:
##   1. 01_ridge_vista.png    — Dry Basalt <=120ms ramp + Ridge_Vista 65-70% framing + zero yaw hijack
##   2. 02_listening_gaze.png — 2-Beat Listening Gaze (FOV <=49, +4..6m near-fog, locked far-fog, clue logged)
##   3. 03_croft_dither.png   — Mock Croft Hearth_Interior wall compression (<0.65m arm + dither fade)
##   4. 04_mire_margin.png    — Sheep Trail -> 1.75m MIRE_MARGIN decel (<=48%) + >=0.14m sink before lethal tarn

const SCENARIO_ID: StringName = &"m0_ridge_and_bog"
const TARGET_SCENE_PATH: String = "res://scenes/m0_greybox_hill/m0_greybox_hill.tscn"
const RIDGE_LIP_WORLD_POS: Vector3 = Vector3(30.0, 4.25, 5.75)


enum Beat {
	BASALT_RAMP = 0,
	RIDGE_VISTA = 1,
	LISTENING_GAZE = 2,
	CROFT_DITHER = 3,
	MIRE_MARGIN = 4,
	DONE = 5,
}


class StepAction:
	var capture_filename: String = ""
	var capture_label: String = ""
	var is_ridge_capture: bool = false
	var finished: bool = false


var current_beat: Beat = Beat.BASALT_RAMP
var beat_ticks: int = 0
var summary: Dictionary = {}

var _ridge_yaw_before_deg: float = 0.0
var _ridge_settled_ticks: int = 0
var _gaze_base_fog_begin: float = 10.0
var _gaze_base_fog_end: float = 75.0
var _saw_mire_margin: bool = false
var _saw_lethal_before_mire: bool = false


static func get_keyframe_specs() -> Array[ReplayContract.ReplayKeyframeSpec]:
	return [
		ReplayContract.ReplayKeyframeSpec.new(
			"ridge_vista",
			"01_ridge_vista.png",
			"Ridge Overlook RIDGE_VISTA framing (65-70% sky/cliff, zero horizontal yaw hijack)"
		),
		ReplayContract.ReplayKeyframeSpec.new(
			"listening_gaze",
			"02_listening_gaze.png",
			"2-Beat Listening Gaze on White-Stone Ring (FOV <= 49 deg, +4-6m near-fog, far-fog locked)"
		),
		ReplayContract.ReplayKeyframeSpec.new(
			"croft_dither",
			"03_croft_dither.png",
			"Mock Croft HEARTH_INTERIOR wall compression (arm < 0.65m, Bayer dither active)"
		),
		ReplayContract.ReplayKeyframeSpec.new(
			"mire_margin",
			"04_mire_margin.png",
			"1.75m MIRE_MARGIN deceleration (<= 48% Walk) and >= 0.14m sink prior to lethal tarn"
		),
	]


func reset() -> void:
	current_beat = Beat.BASALT_RAMP
	beat_ticks = 0
	summary.clear()
	_ridge_yaw_before_deg = 0.0
	_ridge_settled_ticks = 0
	_gaze_base_fog_begin = 10.0
	_gaze_base_fog_end = 75.0
	_saw_mire_margin = false
	_saw_lethal_before_mire = false


func step_beat(player: PlayerController, cam: CameraController) -> StepAction:
	var action: StepAction = StepAction.new()
	match current_beat:
		Beat.BASALT_RAMP:
			_step_basalt_ramp(player, cam)
		Beat.RIDGE_VISTA:
			_step_ridge_vista(player, cam, action)
		Beat.LISTENING_GAZE:
			_step_listening_gaze(player, cam, action)
		Beat.CROFT_DITHER:
			_step_croft_dither(player, cam, action)
		Beat.MIRE_MARGIN:
			_step_mire_margin(player, cam, action)
		Beat.DONE:
			InputRouter.set_virtual_move(Vector2.ZERO)
			action.finished = true
	beat_ticks += 1
	return action


func _advance_beat(next_beat: Beat) -> void:
	current_beat = next_beat
	beat_ticks = -1


func _step_basalt_ramp(player: PlayerController, cam: CameraController) -> void:
	if beat_ticks == 0:
		player.global_position = Vector3(0.0, 0.05, 0.0)
		player.velocity = Vector3.ZERO
		cam.yaw_rad = 0.0
		cam.pitch_rad = deg_to_rad(-10.0)
		InputRouter.set_virtual_stride_gear(InputRouter.StrideGear.WALK)
		InputRouter.set_virtual_move(Vector2.ZERO)
		return

	if beat_ticks == 2:
		InputRouter.set_virtual_move(Vector2(0.0, -1.0))

	# 7 ticks after start (116.7 ms <= 120 ms): verify DRY_BASALT Walk acceleration
	if beat_ticks == 9:
		var horiz_speed: float = Vector3(player.velocity.x, 0.0, player.velocity.z).length()
		summary["dry_basalt_120ms_speed"] = snappedf(horiz_speed, 0.001)
		InputRouter.set_virtual_move(Vector2.ZERO)
		_advance_beat(Beat.RIDGE_VISTA)


func _step_ridge_vista(player: PlayerController, cam: CameraController, action: StepAction) -> void:
	if beat_ticks == 0:
		player.global_position = Vector3(25.2, 4.28, 5.75)
		player.velocity = Vector3.ZERO
		cam.yaw_rad = -PI * 0.5 # Facing east (+X) across open ridge drop-off
		cam.pitch_rad = deg_to_rad(-10.0)
		InputRouter.set_virtual_stride_gear(InputRouter.StrideGear.WALK)
		InputRouter.set_virtual_move(Vector2.ZERO)
		_ridge_settled_ticks = 0
		return

	if beat_ticks < 3:
		return

	if beat_ticks == 3:
		_ridge_yaw_before_deg = rad_to_deg(cam.get_movement_yaw())
		InputRouter.set_virtual_move(Vector2(0.0, -1.0))

	if player.global_position.x < 27.6 and _ridge_settled_ticks == 0 and beat_ticks < 90:
		return

	InputRouter.set_virtual_move(Vector2.ZERO)
	_ridge_settled_ticks += 1

	# Wait 60 ticks (~1.0s) for RIDGE_VISTA critically damped spring to settle cleanly
	if _ridge_settled_ticks == 60:
		var yaw_after_deg: float = rad_to_deg(cam.get_movement_yaw())
		summary["ridge_camera_state"] = String(cam.get_active_state())
		summary["ridge_yaw_drift_deg"] = snappedf(absf(yaw_after_deg - _ridge_yaw_before_deg), 0.001)
		action.capture_filename = "01_ridge_vista.png"
		action.capture_label = "ridge_vista"
		action.is_ridge_capture = true
		_advance_beat(Beat.LISTENING_GAZE)


func _step_listening_gaze(player: PlayerController, cam: CameraController, action: StepAction) -> void:
	if beat_ticks == 0:
		player.global_position = Vector3(-4.5, 0.05, 11.4)
		player.velocity = Vector3.ZERO
		cam.yaw_rad = PI # Facing south (+Z) straight at ClueAnchor_WhiteStoneRing (-4.5, 0, 16.2)
		cam.pitch_rad = deg_to_rad(-5.0)
		InputRouter.set_virtual_move(Vector2.ZERO)
		InputRouter.process_action_state(&"listening_gaze", false)
		return

	if beat_ticks == 12:
		_gaze_base_fog_begin = cam.get_fog_depth_begin()
		_gaze_base_fog_end = cam.get_fog_depth_end()
		InputRouter.process_action_state(&"listening_gaze", true)

	# Hold Gaze for 92 ticks (~1.53s > 1.2s Beat 2 continuous dwell)
	if beat_ticks == 104:
		summary["gaze_camera_state"] = String(cam.get_active_state())
		summary["gaze_fov_deg"] = snappedf(cam.get_active_camera().fov, 0.01)
		summary["gaze_fog_begin_delta"] = snappedf(cam.get_fog_depth_begin() - _gaze_base_fog_begin, 0.01)
		summary["gaze_fog_end_delta"] = snappedf(cam.get_fog_depth_end() - _gaze_base_fog_end, 0.001)
		summary["gaze_clue_logged"] = WorldState.has_clue(&"clue_m0_white_stone_ring")
		action.capture_filename = "02_listening_gaze.png"
		action.capture_label = "listening_gaze"
		_advance_beat(Beat.CROFT_DITHER)


func _step_croft_dither(player: PlayerController, cam: CameraController, action: StepAction) -> void:
	if beat_ticks == 0:
		InputRouter.process_action_state(&"listening_gaze", false)
		InputRouter.set_virtual_move(Vector2.ZERO)
		# Inside Mock Croft backed close to west stone wall (-15.85 inner face), looking east (+X)
		# x=-15.08 yields arm ~0.48m (< 0.65m) so Bayer 4x4 screen-door dither is clearly visible
		player.global_position = Vector3(-15.08, 0.05, 2.0)
		player.velocity = Vector3.ZERO
		cam.yaw_rad = -PI * 0.5
		cam.pitch_rad = 0.0
		return

	if beat_ticks == 48:
		summary["croft_camera_state"] = String(cam.get_active_state())
		summary["croft_arm_length"] = snappedf(cam.get_effective_arm_length(), 0.001)
		summary["croft_dither_alpha"] = snappedf(cam.get_dither_alpha(), 0.001)
		action.capture_filename = "03_croft_dither.png"
		action.capture_label = "croft_dither"
		_advance_beat(Beat.MIRE_MARGIN)


func _step_mire_margin(player: PlayerController, cam: CameraController, action: StepAction) -> void:
	if beat_ticks == 0:
		InputRouter.set_virtual_move(Vector2.ZERO)
		InputRouter.set_virtual_stride_gear(InputRouter.StrideGear.WALK)
		# Start on SHEEP_TRAIL just north of WET_PEAT -> 1.75m MIRE_MARGIN (z = 20.0..21.75)
		player.global_position = Vector3(0.0, 0.05, 15.2)
		player.velocity = Vector3.ZERO
		cam.yaw_rad = PI # Facing south (+Z)
		cam.pitch_rad = deg_to_rad(-16.0)
		_saw_mire_margin = false
		_saw_lethal_before_mire = false
		return

	if beat_ticks >= 4:
		InputRouter.set_virtual_move(Vector2(0.0, -1.0))

	var surf_id: StringName = player.current_surface.surface_id if player.current_surface != null else &""
	if surf_id == &"MIRE_MARGIN":
		_saw_mire_margin = true
	elif surf_id == &"LETHAL_BOG_TARN" and not _saw_mire_margin:
		_saw_lethal_before_mire = true

	# Capture once firmly inside the 1.75m MIRE_MARGIN band (z >= 21.15, well before z = 21.75 lethal tarn)
	if (_saw_mire_margin and player.global_position.z >= 21.15) or beat_ticks >= 240:
		var mire_speed: float = Vector3(player.velocity.x, 0.0, player.velocity.z).length()
		var visual_sink: float = absf(player.visual_rig.position.y)
		var profile_sink: float = player.current_surface.profile.sink_offset_m if player.current_surface != null and player.current_surface.profile != null else 0.0
		summary["mire_surface_id"] = String(surf_id)
		summary["mire_speed_mps"] = snappedf(mire_speed, 0.001)
		summary["mire_sink_offset_m"] = snappedf(maxf(visual_sink, profile_sink), 0.001)
		summary["mire_visual_sink_m"] = snappedf(visual_sink, 0.001)
		summary["mire_detected_before_lethal"] = _saw_mire_margin and not _saw_lethal_before_mire
		InputRouter.set_virtual_move(Vector2.ZERO)
		action.capture_filename = "04_mire_margin.png"
		action.capture_label = "mire_margin"
		_advance_beat(Beat.DONE)
