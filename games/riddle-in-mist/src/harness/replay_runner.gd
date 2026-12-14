class_name ReplayRunner
extends Node

## Layer 2 windowed deterministic 60 Hz replay & PNG/telemetry capture harness (ADR-006, TECH_DESIGN.md §7.2).
## Runs at process_physics_priority = -10 so virtual inputs are injected before Player/Camera/Gaze tick.

const MAX_WATCHDOG_TICKS: int = 7200
const TARGET_PNG_WIDTH: int = 1280
const TARGET_PNG_HEIGHT: int = 800

@export var auto_start: bool = true

var scenario_name: String = "m0_ridge_and_bog"
var out_dir: String = "/tmp/verify_m0"

var _scenario_m0: M0RidgeAndBogScenario = null
var _scenario_m1: M1LochMorFullLoopScenario = null
var _world_root: Node3D = null
var _player: PlayerController = null
var _camera_controller: CameraController = null

var _is_running: bool = false
var _is_capturing: bool = false
var _tick: int = 0
var _frame_times_ms: PackedFloat32Array = PackedFloat32Array()
var _samples: Array[Dictionary] = []
var _keyframe_records: Dictionary = {}


func _ready() -> void:
	process_physics_priority = -10
	if not auto_start:
		return
	# Never auto-quit when instantiated inside headless Layer 1 GUT smoke tests
	if DisplayServer.get_name().contains("headless"):
		return
	if get_tree().current_scene != self:
		return

	_parse_cli_args()
	_start_replay()


func _parse_cli_args() -> void:
	for arg: String in OS.get_cmdline_user_args():
		if arg.begins_with("--scenario="):
			scenario_name = arg.substr("--scenario=".length())
		elif arg.begins_with("--out="):
			out_dir = arg.substr("--out=".length())


func _start_replay() -> void:
	# Prevent macOS WindowServer/App Nap occlusion throttling during automated Layer 2 capture
	OS.low_processor_usage_mode = false
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	DisplayServer.window_set_flag(DisplayServer.WINDOW_FLAG_ALWAYS_ON_TOP, true)
	Engine.max_fps = 0
	var dir_err: int = DirAccess.make_dir_recursive_absolute(out_dir)
	if dir_err != OK:
		printerr("[ReplayRunner] Failed to create output directory: %s (err=%d)" % [out_dir, dir_err])
		get_tree().quit(1)
		return

	WorldState.reset_for_test()
	InputRouter.reset_for_test()
	SaveCoordinator.reset_for_test(out_dir.path_join("saves"))
	# Must enable replay_mode BEFORE instantiating target scene so desktop mouse is never captured
	InputRouter.set_replay_mode(true)

	var target_scene_path: String = M0RidgeAndBogScenario.TARGET_SCENE_PATH
	_scenario_m0 = null
	_scenario_m1 = null
	if scenario_name == String(M1LochMorFullLoopScenario.SCENARIO_ID):
		_scenario_m1 = M1LochMorFullLoopScenario.new()
		_scenario_m1.reset()
		target_scene_path = M1LochMorFullLoopScenario.TARGET_SCENE_PATH
	else:
		_scenario_m0 = M0RidgeAndBogScenario.new()
		_scenario_m0.reset()
		target_scene_path = M0RidgeAndBogScenario.TARGET_SCENE_PATH

	var packed: Resource = load(target_scene_path)
	if not (packed is PackedScene):
		printerr("[ReplayRunner] Failed to load target scene: %s" % target_scene_path)
		get_tree().quit(1)
		return

	_world_root = (packed as PackedScene).instantiate() as Node3D
	add_child(_world_root)

	var p_node: Node = _world_root.get_node_or_null("PlayerGreybox")
	if not (p_node is PlayerController):
		printerr("[ReplayRunner] PlayerGreybox not found in target scene.")
		get_tree().quit(1)
		return

	_player = p_node as PlayerController
	_camera_controller = _player.camera_controller
	_player.set_debug_readout_visible(false)

	_tick = 0
	_samples.clear()
	_keyframe_records.clear()
	_frame_times_ms.clear()
	_is_running = true


func _process(delta: float) -> void:
	if _is_running and not _is_capturing:
		_frame_times_ms.append(delta * 1000.0)


func _physics_process(_delta: float) -> void:
	if not _is_running or _is_capturing:
		return

	if _tick >= MAX_WATCHDOG_TICKS:
		printerr("[ReplayRunner] Watchdog timeout exceeded (%d ticks)." % MAX_WATCHDOG_TICKS)
		_finalize_and_quit(true)
		return

	var action: M0RidgeAndBogScenario.StepAction = null
	if _scenario_m1 != null:
		action = _scenario_m1.step_beat(_world_root, _player, _camera_controller)
	else:
		action = _scenario_m0.step_beat(_player, _camera_controller)
	_record_sample()
	_tick += 1

	if action.capture_filename != "":
		_is_capturing = true
		call_deferred("_capture_keyframe_async", action)
		return

	if action.finished:
		_is_running = false
		call_deferred("_finalize_and_quit", false)


func _capture_keyframe_async(action: M0RidgeAndBogScenario.StepAction) -> void:
	# Keep window foregrounded on macOS Metal so RenderingServer never throttles frame_post_draw
	DisplayServer.window_move_to_foreground()
	await get_tree().process_frame
	await get_tree().process_frame
	RenderingServer.force_draw(false)
	await get_tree().process_frame

	var viewport: Viewport = get_viewport()
	var img: Image = viewport.get_texture().get_image()
	if img != null and (img.get_width() != TARGET_PNG_WIDTH or img.get_height() != TARGET_PNG_HEIGHT):
		img.resize(TARGET_PNG_WIDTH, TARGET_PNG_HEIGHT, Image.INTERPOLATE_LANCZOS)

	var png_path: String = out_dir.path_join(action.capture_filename)
	var save_err: int = img.save_png(png_path) if img != null else ERR_CANT_CREATE
	if save_err != OK:
		printerr("[ReplayRunner] Failed to save PNG: %s (err=%d)" % [png_path, save_err])

	var record: Dictionary = {
		"file": action.capture_filename,
		"tick": _tick,
		"camera_state": String(_camera_controller.get_active_state()),
		"fov_deg": snappedf(_camera_controller.get_active_camera().fov, 0.01),
		"arm_length": snappedf(_camera_controller.get_effective_arm_length(), 0.001),
		"dither_alpha": snappedf(_camera_controller.get_dither_alpha(), 0.001),
		"surface_id": String(_player.current_surface.surface_id) if _player.current_surface != null else "",
	}

	if action.is_ridge_capture:
		var cam3d: Camera3D = _camera_controller.get_active_camera()
		var vp_size: Vector2 = viewport.get_visible_rect().size
		var lip_world: Vector3 = M1LochMorFullLoopScenario.RIDGE_LIP_WORLD_POS if _scenario_m1 != null else M0RidgeAndBogScenario.RIDGE_LIP_WORLD_POS
		var projected: Vector2 = cam3d.unproject_position(lip_world)
		var lip_ratio: float = projected.y / maxf(1.0, vp_size.y)
		var framing: Dictionary = ReplayContract.compute_sky_and_cliff_ratio(img, lip_ratio)
		var active_summary: Dictionary = _scenario_m1.summary if _scenario_m1 != null else _scenario_m0.summary
		active_summary["ridge_sky_cliff_ratio"] = framing["lip_screen_y_ratio"]
		active_summary["ridge_rendered_sky_cliff_ratio"] = framing["rendered_sky_cliff_ratio"]
		active_summary["ridge_upper_cool_vista_share"] = framing["upper_cool_vista_share"]
		record["framing"] = framing

	print("[ReplayRunner] Captured %s at tick %d (state=%s, surface=%s)" % [
		action.capture_filename,
		_tick,
		String(_camera_controller.get_active_state()),
		String(_player.current_surface.surface_id) if _player.current_surface != null else "",
	])
	_keyframe_records[action.capture_label] = record
	_is_capturing = false


func _record_sample() -> void:
	var s: ReplayContract.TelemetrySample = ReplayContract.TelemetrySample.new()
	s.tick = _tick
	s.player_pos = _player.global_position
	s.speed_mps = Vector3(_player.velocity.x, 0.0, _player.velocity.z).length()
	s.surface_id = _player.current_surface.surface_id if _player.current_surface != null else &""
	s.sink_offset_m = absf(_player.visual_rig.position.y)
	s.camera_state = _camera_controller.get_active_state()
	s.yaw_deg = rad_to_deg(_camera_controller.get_movement_yaw())
	s.fov_deg = _camera_controller.get_active_camera().fov
	s.arm_length = _camera_controller.get_effective_arm_length()
	s.dither_alpha = _camera_controller.get_dither_alpha()
	s.fog_depth_begin = _camera_controller.get_fog_depth_begin()
	s.fog_depth_end = _camera_controller.get_fog_depth_end()
	s.logged_clues = WorldState.logged_clue_ids.size()
	s.frame_time_ms = _frame_times_ms[_frame_times_ms.size() - 1] if not _frame_times_ms.is_empty() else 16.67
	_samples.append(s.to_dict())


func _finalize_and_quit(timed_out: bool) -> void:
	var active_summary: Dictionary = _scenario_m1.summary if _scenario_m1 != null else _scenario_m0.summary
	var assertions: Array[ReplayContract.AssertionResult] = (
		ReplayContract.evaluate_m1_assertions(active_summary)
		if _scenario_m1 != null
		else ReplayContract.evaluate_m0_assertions(active_summary)
	)
	var all_ok: bool = (not timed_out) and ReplayContract.all_passed(assertions)

	var assertion_dicts: Array[Dictionary] = []
	for res: ReplayContract.AssertionResult in assertions:
		assertion_dicts.append(res.to_dict())

	var vp_size: Vector2 = get_viewport().get_visible_rect().size
	var p95_ms: float = _compute_p95_frame_ms()
	var report: Dictionary = {
		"schema_version": ReplayContract.SCHEMA_VERSION,
		"scenario": scenario_name,
		"passed": all_ok,
		"timed_out": timed_out,
		"total_ticks": _tick,
		"viewport_size": [int(vp_size.x), int(vp_size.y)],
		"p95_frame_time_ms": snappedf(p95_ms, 0.01),
		"assertions": assertion_dicts,
		"keyframes": _keyframe_records,
		"summary": active_summary,
		"samples_summary": {
			"count": _samples.size(),
			"first": _samples[0] if not _samples.is_empty() else {},
			"last": _samples[_samples.size() - 1] if not _samples.is_empty() else {},
		},
	}

	var json_path: String = out_dir.path_join("telemetry.json")
	var f: FileAccess = FileAccess.open(json_path, FileAccess.WRITE)
	if f != null:
		f.store_string(JSON.stringify(report, "  "))
		f.close()
	else:
		printerr("[ReplayRunner] Failed to write telemetry.json at %s" % json_path)
		all_ok = false

	print("=== Layer 2 Replay Summary (%s) ===" % scenario_name)
	for res: ReplayContract.AssertionResult in assertions:
		var tag: String = "PASS" if res.passed else "FAIL"
		print("  [%s] %s | expected: %s | actual: %s" % [tag, res.name, res.expected, res.actual])
	print("Overall: %s | p95 frame time: %.2f ms | output: %s" % ["PASS" if all_ok else "FAIL", p95_ms, out_dir])

	get_tree().quit(0 if all_ok else 1)


func _compute_p95_frame_ms() -> float:
	if _frame_times_ms.is_empty():
		return 16.67
	var sorted: Array[float] = []
	for v: float in _frame_times_ms:
		sorted.append(v)
	sorted.sort()
	var idx: int = clampi(int(floorf(float(sorted.size() - 1) * 0.95)), 0, sorted.size() - 1)
	return sorted[idx]
