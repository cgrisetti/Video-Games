extends Node

## Debug-only In-Game Playtest Pin capture autoload (`F9`).
## Drops a timestamped JSON telemetry snapshot + 1280x800 PNG into `docs/playtest_pins/`
## so human playtest feel/camera/visual catches flow directly to Studio Board & game-designer.
## Strictly disabled in release exports and ignored during Layer 2 `InputRouter.replay_mode`.

const SCHEMA_VERSION: int = 1
const MAX_RECENT_EVENTS: int = 16
const DEFAULT_PINS_RES_DIR: String = "res://docs/playtest_pins"
const TARGET_PNG_WIDTH: int = 1280
const TARGET_PNG_HEIGHT: int = 800
const TOAST_DURATION_SEC: float = 2.6

var override_output_dir: String = ""
var last_myth_state: StringName = &""
var last_camera_state: StringName = &"WAYFARER_OTS"
var last_surface_id: StringName = &"DRY_BASALT"
var last_surface_submerged: bool = false
var last_exertion_ratio: float = 0.0

var _recent_events: Array[String] = []
var _is_capturing: bool = false
var _pin_counter: int = 0
var _toast_layer: CanvasLayer = null
var _toast_label: Label = null
var _toast_remaining: float = 0.0


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	_connect_event_bus()
	if OS.is_debug_build() and not DisplayServer.get_name().contains("headless"):
		_build_toast_ui()


func _exit_tree() -> void:
	_disconnect_event_bus()


func _process(delta: float) -> void:
	if _toast_remaining > 0.0:
		_toast_remaining = maxf(0.0, _toast_remaining - maxf(0.0, delta))
		if _toast_remaining <= 0.0 and _toast_layer != null:
			_toast_layer.visible = false


func _unhandled_key_input(event: InputEvent) -> void:
	if not OS.is_debug_build():
		return
	if InputRouter.replay_mode or _is_capturing:
		return
	if event is InputEventKey:
		var key_ev: InputEventKey = event as InputEventKey
		if key_ev.pressed and not key_ev.echo and key_ev.keycode == KEY_F9:
			get_viewport().set_input_as_handled()
			trigger_f9_capture("F9 playtest pin")


func reset_for_test(custom_output_dir: String = "") -> void:
	override_output_dir = custom_output_dir
	last_myth_state = &""
	last_camera_state = &"WAYFARER_OTS"
	last_surface_id = &"DRY_BASALT"
	last_surface_submerged = false
	last_exertion_ratio = 0.0
	_recent_events.clear()
	_is_capturing = false
	_pin_counter = 0


func get_recent_events() -> Array[String]:
	return _recent_events.duplicate()


func record_event(entry: String) -> void:
	if entry.is_empty():
		return
	_recent_events.append(entry)
	while _recent_events.size() > MAX_RECENT_EVENTS:
		_recent_events.remove_at(0)


func trigger_f9_capture(note: String = "F9 playtest pin") -> void:
	if _is_capturing:
		return
	if InputRouter.replay_mode:
		return
	_is_capturing = true
	call_deferred("_capture_async", note)


func _capture_async(note: String) -> void:
	var had_toast: bool = _toast_layer != null and _toast_layer.visible
	if _toast_layer != null:
		_toast_layer.visible = false

	var img: Image = null
	if not DisplayServer.get_name().contains("headless"):
		await RenderingServer.frame_post_draw
		var vp: Viewport = get_viewport()
		if vp != null and vp.get_texture() != null:
			img = vp.get_texture().get_image()
			if img != null and (img.get_width() != TARGET_PNG_WIDTH or img.get_height() != TARGET_PNG_HEIGHT):
				img.resize(TARGET_PNG_WIDTH, TARGET_PNG_HEIGHT, Image.INTERPOLATE_LANCZOS)

	var snapshot: Dictionary = build_telemetry_snapshot(note)
	var out_dir: String = get_resolved_output_dir()
	var saved: Dictionary = save_pin_to_dir(out_dir, snapshot, img)
	var ok_val: Variant = saved.get("ok", false)
	var ok: bool = ok_val if ok_val is bool else false
	var pin_id_val: Variant = snapshot.get("pin_id", "pin")
	var pin_id: String = pin_id_val if pin_id_val is String else "pin"

	if ok:
		print("[PlaytestPin] Saved %s -> %s" % [pin_id, out_dir])
		_show_toast("Playtest Pin saved: %s" % pin_id)
	else:
		printerr("[PlaytestPin] Failed to save pin in %s" % out_dir)
		if had_toast and _toast_layer != null:
			_toast_layer.visible = true

	_is_capturing = false


func get_resolved_output_dir() -> String:
	if not override_output_dir.is_empty():
		return ProjectSettings.globalize_path(override_output_dir)
	return ProjectSettings.globalize_path(DEFAULT_PINS_RES_DIR)


func build_telemetry_snapshot(note: String = "") -> Dictionary:
	_pin_counter += 1
	var dt: Dictionary = Time.get_datetime_dict_from_system(true)
	var year_i: int = _dict_int(dt, "year", 2026)
	var month_i: int = _dict_int(dt, "month", 1)
	var day_i: int = _dict_int(dt, "day", 1)
	var hour_i: int = _dict_int(dt, "hour", 0)
	var min_i: int = _dict_int(dt, "minute", 0)
	var sec_i: int = _dict_int(dt, "second", 0)
	var stamp: String = "%04d%02d%02d_%02d%02d%02d" % [year_i, month_i, day_i, hour_i, min_i, sec_i]
	var iso_utc: String = "%04d-%02d-%02dT%02d:%02d:%02dZ" % [year_i, month_i, day_i, hour_i, min_i, sec_i]
	var pin_id: String = "pin_%s_%02d" % [stamp, _pin_counter]

	var scene_path: String = ""
	var cur_scene: Node = get_tree().current_scene if get_tree() != null else null
	if cur_scene != null:
		scene_path = cur_scene.scene_file_path
		if scene_path.is_empty():
			scene_path = cur_scene.name

	var player: PlayerController = _find_active_player(cur_scene)
	var pos: Vector3 = WorldState.player_position
	var vel: Vector3 = Vector3.ZERO
	var surface_id: String = String(last_surface_id)
	var is_submerged: bool = last_surface_submerged
	var cam_state: String = String(last_camera_state)
	var fov_deg: float = 70.0
	var arm_length: float = 3.8

	if player != null:
		pos = player.global_position
		vel = player.velocity
		if player.current_surface != null:
			surface_id = String(player.current_surface.surface_id)
			is_submerged = player.current_surface.is_submerged
		if player.camera_controller != null:
			cam_state = String(player.camera_controller.get_active_state())
			arm_length = player.camera_controller.get_effective_arm_length()
			var active_cam: Camera3D = player.camera_controller.get_active_camera()
			if active_cam != null:
				fov_deg = active_cam.fov

	return {
		"schema_version": SCHEMA_VERSION,
		"pin_id": pin_id,
		"timestamp_utc": iso_utc,
		"scene_path": scene_path,
		"domain_id": String(WorldState.active_domain_id),
		"player_pos": [snappedf(pos.x, 0.01), snappedf(pos.y, 0.01), snappedf(pos.z, 0.01)],
		"player_velocity": [snappedf(vel.x, 0.01), snappedf(vel.y, 0.01), snappedf(vel.z, 0.01)],
		"surface_id": surface_id,
		"is_submerged": is_submerged,
		"camera_state": cam_state,
		"fov_deg": snappedf(fov_deg, 0.01),
		"arm_length": snappedf(arm_length, 0.001),
		"vitality_hits": WorldState.vitality_hits,
		"exertion_ratio": snappedf(last_exertion_ratio, 0.001),
		"is_chilled_soaked": WorldState.is_chilled_soaked,
		"is_at_hearth": WorldState.is_at_hearth,
		"is_in_hazard": WorldState.is_in_hazard,
		"myth_state": String(last_myth_state),
		"logged_clue_count": WorldState.logged_clue_ids.size(),
		"equipped_belt_item_id": String(WorldState.equipped_belt_item_id),
		"recent_events": _recent_events.duplicate(),
		"note": note,
		"image_file": "%s.png" % pin_id,
	}


func save_pin_to_dir(abs_dir: String, snapshot: Dictionary, img: Image = null) -> Dictionary:
	var dir_err: int = DirAccess.make_dir_recursive_absolute(abs_dir)
	if dir_err != OK:
		return {"ok": false, "error": dir_err}

	var pin_id_val: Variant = snapshot.get("pin_id", "pin_unknown")
	var pin_id: String = pin_id_val if pin_id_val is String else "pin_unknown"
	var png_saved: bool = false
	var png_path: String = abs_dir.path_join("%s.png" % pin_id)
	if img != null:
		var img_err: int = img.save_png(png_path)
		png_saved = img_err == OK
	if not png_saved:
		snapshot["image_file"] = ""

	var json_path: String = abs_dir.path_join("%s.json" % pin_id)
	var f: FileAccess = FileAccess.open(json_path, FileAccess.WRITE)
	if f == null:
		return {"ok": false, "error": FileAccess.get_open_error()}
	f.store_string(JSON.stringify(snapshot, "  ") + "\n")
	f.close()

	return {
		"ok": true,
		"json_path": json_path,
		"png_path": png_path if png_saved else "",
		"pin_id": pin_id,
	}


func _dict_int(dict: Dictionary, key: String, fallback: int) -> int:
	if dict.has(key):
		var v: Variant = dict[key]
		if v is int:
			return v
		if v is float:
			var fv: float = v
			return int(fv)
	return fallback


func _find_active_player(root: Node) -> PlayerController:
	if root == null:
		return null
	if root is PlayerController:
		return root as PlayerController
	var direct: Node = root.get_node_or_null("PlayerGreybox")
	if direct is PlayerController:
		return direct as PlayerController
	for child: Node in root.get_children():
		var found: PlayerController = _find_active_player(child)
		if found != null:
			return found
	return null


func _build_toast_ui() -> void:
	_toast_layer = CanvasLayer.new()
	_toast_layer.name = "PlaytestPinToastLayer"
	_toast_layer.layer = 99
	_toast_layer.visible = false
	add_child(_toast_layer)

	var panel: PanelContainer = PanelContainer.new()
	panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	panel.set_anchors_preset(Control.PRESET_TOP_LEFT)
	panel.offset_left = 14.0
	panel.offset_top = 14.0
	panel.offset_right = 360.0
	panel.offset_bottom = 48.0
	_toast_layer.add_child(panel)

	_toast_label = Label.new()
	_toast_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_toast_label.text = ""
	panel.add_child(_toast_label)


func _show_toast(message: String) -> void:
	if _toast_layer == null or _toast_label == null:
		return
	_toast_label.text = message
	_toast_layer.visible = true
	_toast_remaining = TOAST_DURATION_SEC


func _connect_event_bus() -> void:
	if not EventBus.surface_changed.is_connected(_on_surface_changed):
		EventBus.surface_changed.connect(_on_surface_changed)
	if not EventBus.camera_state_changed.is_connected(_on_camera_state_changed):
		EventBus.camera_state_changed.connect(_on_camera_state_changed)
	if not EventBus.myth_state_changed.is_connected(_on_myth_state_changed):
		EventBus.myth_state_changed.connect(_on_myth_state_changed)
	if not EventBus.gaze_clue_logged.is_connected(_on_gaze_clue_logged):
		EventBus.gaze_clue_logged.connect(_on_gaze_clue_logged)
	if not EventBus.threshold_recovery_executed.is_connected(_on_threshold_recovery_executed):
		EventBus.threshold_recovery_executed.connect(_on_threshold_recovery_executed)
	if not EventBus.vitality_changed.is_connected(_on_vitality_changed):
		EventBus.vitality_changed.connect(_on_vitality_changed)
	if not EventBus.exertion_changed.is_connected(_on_exertion_changed):
		EventBus.exertion_changed.connect(_on_exertion_changed)
	if not EventBus.hearth_craft_completed.is_connected(_on_hearth_craft_completed):
		EventBus.hearth_craft_completed.connect(_on_hearth_craft_completed)
	if not EventBus.hearth_craft_ruined.is_connected(_on_hearth_craft_ruined):
		EventBus.hearth_craft_ruined.connect(_on_hearth_craft_ruined)


func _disconnect_event_bus() -> void:
	if EventBus.surface_changed.is_connected(_on_surface_changed):
		EventBus.surface_changed.disconnect(_on_surface_changed)
	if EventBus.camera_state_changed.is_connected(_on_camera_state_changed):
		EventBus.camera_state_changed.disconnect(_on_camera_state_changed)
	if EventBus.myth_state_changed.is_connected(_on_myth_state_changed):
		EventBus.myth_state_changed.disconnect(_on_myth_state_changed)
	if EventBus.gaze_clue_logged.is_connected(_on_gaze_clue_logged):
		EventBus.gaze_clue_logged.disconnect(_on_gaze_clue_logged)
	if EventBus.threshold_recovery_executed.is_connected(_on_threshold_recovery_executed):
		EventBus.threshold_recovery_executed.disconnect(_on_threshold_recovery_executed)
	if EventBus.vitality_changed.is_connected(_on_vitality_changed):
		EventBus.vitality_changed.disconnect(_on_vitality_changed)
	if EventBus.exertion_changed.is_connected(_on_exertion_changed):
		EventBus.exertion_changed.disconnect(_on_exertion_changed)
	if EventBus.hearth_craft_completed.is_connected(_on_hearth_craft_completed):
		EventBus.hearth_craft_completed.disconnect(_on_hearth_craft_completed)
	if EventBus.hearth_craft_ruined.is_connected(_on_hearth_craft_ruined):
		EventBus.hearth_craft_ruined.disconnect(_on_hearth_craft_ruined)


func _on_surface_changed(surface_id: StringName, is_submerged: bool) -> void:
	last_surface_id = surface_id
	last_surface_submerged = is_submerged
	record_event("surface:%s%s" % [String(surface_id), "(submerged)" if is_submerged else ""])


func _on_camera_state_changed(state_id: StringName) -> void:
	last_camera_state = state_id
	record_event("camera:%s" % String(state_id))


func _on_myth_state_changed(myth_id: StringName, _previous_state: StringName, next_state: StringName) -> void:
	last_myth_state = next_state
	record_event("myth:%s->%s" % [String(myth_id), String(next_state)])


func _on_gaze_clue_logged(clue_id: StringName) -> void:
	record_event("clue:%s" % String(clue_id))


func _on_threshold_recovery_executed(domain_id: StringName, cairn_id: StringName, failure_clue_id: StringName) -> void:
	record_event("recovery:%s@%s(+%s)" % [String(domain_id), String(cairn_id), String(failure_clue_id)])


func _on_vitality_changed(current_hits: int, max_hits: int) -> void:
	record_event("vitality:%d/%d" % [current_hits, max_hits])


func _on_exertion_changed(exertion_ratio: float) -> void:
	last_exertion_ratio = exertion_ratio


func _on_hearth_craft_completed(recipe_id: StringName, _output_item_id: StringName, used_swift: bool) -> void:
	record_event("craft_ok:%s%s" % [String(recipe_id), "(swift)" if used_swift else ""])


func _on_hearth_craft_ruined(recipe_id: StringName, reason: String, _consumed: Array[StringName]) -> void:
	record_event("craft_ruined:%s(%s)" % [String(recipe_id), reason])
