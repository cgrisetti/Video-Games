extends Node

## Device-agnostic Gamepad + KB+M InputRouter with 3-gear stride, accessibility toggles,
## Mantle input buffering, RT/LMB release-safety latch, runtime rebinding, and replay hooks.

enum Modality {
	KBM = 0,
	GAMEPAD = 1,
}

enum StrideGear {
	STROLL = 0,
	WALK = 1,
	BRISK = 2,
}

const MANTLE_BUFFER_SEC: float = 0.15
const INSTRUMENT_EXIT_GRACE_SEC: float = 0.08
const STRUM_HOLD_THRESHOLD_SEC: float = 0.36
const MOUSE_SENSITIVITY: float = 0.0028
const STICK_LOOK_SPEED_RAD: float = 2.6

const REBINDABLE_ACTIONS: Array[StringName] = [
	&"move_forward",
	&"move_back",
	&"move_left",
	&"move_right",
	&"sprint",
	&"mantle",
	&"evade",
	&"ward_disrupt",
	&"interact",
	&"listening_gaze",
	&"instrument_ready",
	&"primary_action_rt",
	&"cycle_active_song",
	&"folio_quick",
	&"folio_full",
]

var active_modality: Modality = Modality.KBM
var kbm_stride_gear: StrideGear = StrideGear.WALK

var is_sprint_active: bool = false
var is_gaze_active: bool = false
var is_instrument_ready: bool = false
var is_folio_quick_open: bool = false
var is_folio_full_open: bool = false
var is_capture_suspended: bool = false

var _is_parley_active: bool = false
var _is_craft_active: bool = false
var _instrument_key_held: bool = false
var _instrument_rmb_latched: bool = false
var _primary_rt_pressed: bool = false
var _swallow_tool_until_release: bool = false
var _instrument_exit_grace_remaining: float = 0.0
var _mantle_buffer_remaining: float = 0.0
var _strum_hold_active: bool = false
var _strum_hold_bloomed: bool = false
var _strum_hold_elapsed: float = 0.0
var _strum_hold_direction: StringName = &""
var _strum_hold_source: StringName = &""
var _pending_mouse_look: Vector2 = Vector2.ZERO
var _action_pressed_state: Dictionary[StringName, bool] = {}

## Replay injection state (used by Layer 2 deterministic harness in M0.4)
var replay_mode: bool = false
var _virtual_move: Vector2 = Vector2.ZERO
var _virtual_look_delta: Vector2 = Vector2.ZERO

## Snapshot of default InputMap events for clean reset_bindings_to_default()
class _BindingSnapshot:
	var events: Array[InputEvent] = []


var _default_bindings: Dictionary[StringName, _BindingSnapshot] = {}


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	_snapshot_default_bindings()
	var _e1: int = EventBus.pause_toggled.connect(_on_pause_toggled)
	var _e2: int = EventBus.parley_started.connect(_on_parley_started)
	var _e3: int = EventBus.parley_ended.connect(_on_parley_ended)
	var _e4: int = EventBus.hearth_craft_started.connect(_on_hearth_craft_started)
	var _e5: int = EventBus.hearth_craft_ended.connect(_on_hearth_craft_ended)


func _on_pause_toggled(_is_paused: bool) -> void:
	clear_held_states_on_pause()


func _on_parley_started(_speaker_id: StringName) -> void:
	_is_parley_active = true
	_clear_movement_and_look_for_ui()


func _on_parley_ended(_speaker_id: StringName) -> void:
	_is_parley_active = false
	_pending_mouse_look = Vector2.ZERO


func _on_hearth_craft_started(_recipe_id: StringName) -> void:
	_is_craft_active = true
	_clear_movement_and_look_for_ui()


func _on_hearth_craft_ended(_recipe_id: StringName) -> void:
	_is_craft_active = false
	_pending_mouse_look = Vector2.ZERO


func _clear_movement_and_look_for_ui() -> void:
	_pending_mouse_look = Vector2.ZERO
	_mantle_buffer_remaining = 0.0
	_instrument_key_held = false
	_instrument_rmb_latched = false
	_primary_rt_pressed = false
	_swallow_tool_until_release = false
	_instrument_exit_grace_remaining = 0.0
	_action_pressed_state.clear()
	_cancel_strum_hold()
	if not WorldState.toggle_sprint:
		is_sprint_active = false
	if not WorldState.toggle_gaze:
		is_gaze_active = false
	if is_instrument_ready:
		is_instrument_ready = false
		EventBus.instrument_ready_changed.emit(false)


func is_modal_ui_active() -> bool:
	return _is_parley_active or _is_craft_active


func is_cursor_ui_active() -> bool:
	return _is_parley_active or _is_craft_active or is_folio_full_open


func clear_held_states_on_pause() -> void:
	if not WorldState.toggle_sprint:
		is_sprint_active = false
	if not WorldState.toggle_gaze:
		is_gaze_active = false
	_instrument_key_held = false
	_instrument_rmb_latched = false
	if not WorldState.toggle_instrument and is_instrument_ready:
		is_instrument_ready = false
		EventBus.instrument_ready_changed.emit(false)
	_primary_rt_pressed = false
	_swallow_tool_until_release = false
	_instrument_exit_grace_remaining = 0.0
	_cancel_strum_hold()
	_pending_mouse_look = Vector2.ZERO
	_action_pressed_state.clear()


func _process(delta: float) -> void:
	if get_tree().paused:
		return
	step_timers(delta)


func step_timers(delta: float) -> void:
	if _instrument_exit_grace_remaining > 0.0:
		_instrument_exit_grace_remaining = maxf(0.0, _instrument_exit_grace_remaining - delta)
	if _mantle_buffer_remaining > 0.0:
		_mantle_buffer_remaining = maxf(0.0, _mantle_buffer_remaining - delta)
	if _strum_hold_active:
		_strum_hold_elapsed += maxf(0.0, delta)
		if not _strum_hold_bloomed and _strum_hold_elapsed >= STRUM_HOLD_THRESHOLD_SEC:
			_strum_hold_bloomed = true
			EventBus.strum_hold_bloomed.emit(_strum_hold_direction)


func _input(event: InputEvent) -> void:
	if replay_mode or is_capture_suspended:
		return

	_update_modality_from_event(event)

	if event.is_action_pressed(&"pause_menu"):
		var next_paused: bool = not get_tree().paused
		get_tree().paused = next_paused
		EventBus.pause_toggled.emit(next_paused)
		return

	if get_tree().paused:
		return

	if is_modal_ui_active():
		_pending_mouse_look = Vector2.ZERO
		return

	if event is InputEventMouseMotion:
		if is_cursor_ui_active():
			_pending_mouse_look = Vector2.ZERO
			return
		var motion: InputEventMouseMotion = event as InputEventMouseMotion
		_pending_mouse_look += motion.relative * MOUSE_SENSITIVITY
		return

	if event.is_action_pressed(&"stride_gear_up"):
		shift_kbm_stride_gear(1)
		return
	if event.is_action_pressed(&"stride_gear_down"):
		shift_kbm_stride_gear(-1)
		return

	_handle_action_event(event, &"sprint")
	_handle_action_event(event, &"listening_gaze")
	_handle_action_event(event, &"instrument_ready")
	if not is_cursor_ui_active():
		_handle_action_event(event, &"primary_action_rt")
		_handle_action_event(event, &"cycle_active_song")
	_handle_action_event(event, &"strum_alt")
	_handle_action_event(event, &"mantle")
	_handle_action_event(event, &"evade")
	_handle_action_event(event, &"ward_disrupt")
	_handle_action_event(event, &"interact")
	_handle_action_event(event, &"folio_quick")
	_handle_action_event(event, &"folio_full")


func _handle_action_event(event: InputEvent, action_name: StringName) -> void:
	var was_pressed: bool = _action_pressed_state[action_name] if _action_pressed_state.has(action_name) else false
	if event.is_action_pressed(action_name, false, false):
		if not was_pressed:
			_action_pressed_state[action_name] = true
			process_action_state(action_name, true)
	elif event.is_action_released(action_name, false):
		if was_pressed:
			_action_pressed_state[action_name] = false
			process_action_state(action_name, false)


func _update_modality_from_event(event: InputEvent) -> void:
	var detected: Modality = active_modality
	if event is InputEventJoypadButton:
		detected = Modality.GAMEPAD
	elif event is InputEventJoypadMotion:
		var joy_motion: InputEventJoypadMotion = event as InputEventJoypadMotion
		if absf(joy_motion.axis_value) > 0.2:
			detected = Modality.GAMEPAD
	elif event is InputEventKey or event is InputEventMouseButton:
		detected = Modality.KBM
	elif event is InputEventMouseMotion:
		var mouse_motion: InputEventMouseMotion = event as InputEventMouseMotion
		if mouse_motion.relative.length() > 1.0:
			detected = Modality.KBM

	if detected != active_modality:
		active_modality = detected
		EventBus.input_modality_changed.emit(int(active_modality))


func shift_kbm_stride_gear(delta_step: int) -> void:
	var next_gear: int = clampi(int(kbm_stride_gear) + delta_step, int(StrideGear.STROLL), int(StrideGear.BRISK))
	if next_gear != int(kbm_stride_gear):
		kbm_stride_gear = next_gear as StrideGear
		EventBus.stride_gear_changed.emit(int(kbm_stride_gear))


func process_action_state(action_name: StringName, pressed: bool) -> void:
	match action_name:
		&"sprint":
			if is_folio_full_open:
				is_sprint_active = false
			elif WorldState.toggle_sprint:
				if pressed:
					is_sprint_active = not is_sprint_active
			else:
				is_sprint_active = pressed

		&"listening_gaze":
			if pressed:
				# ADR-017: KB+M Q -> Hold RMB hand-off latches braced stance and suppresses Listening Gaze
				if not WorldState.toggle_instrument and active_modality == Modality.KBM and _instrument_key_held:
					_instrument_rmb_latched = true
					is_gaze_active = false
					return
				if WorldState.toggle_gaze:
					is_gaze_active = not is_gaze_active
				else:
					is_gaze_active = true
			else:
				if _instrument_rmb_latched:
					_instrument_rmb_latched = false
					if not _instrument_key_held and not WorldState.toggle_instrument and is_instrument_ready:
						is_instrument_ready = false
						_on_instrument_ready_exited()
						EventBus.instrument_ready_changed.emit(false)
					return
				if not WorldState.toggle_gaze:
					is_gaze_active = false

		&"instrument_ready":
			var was_ready: bool = is_instrument_ready
			if WorldState.toggle_instrument:
				_instrument_key_held = false
				_instrument_rmb_latched = false
				if pressed:
					is_instrument_ready = not is_instrument_ready
			else:
				_instrument_key_held = pressed
				is_instrument_ready = _instrument_key_held or _instrument_rmb_latched

			if was_ready != is_instrument_ready:
				if is_instrument_ready and is_folio_full_open:
					set_folio_full_open(false)
				if was_ready and not is_instrument_ready:
					_on_instrument_ready_exited()
				EventBus.instrument_ready_changed.emit(is_instrument_ready)

		&"primary_action_rt":
			if pressed:
				_primary_rt_pressed = true
				if is_instrument_ready:
					var dir: StringName = get_cardinal_direction()
					_begin_strum_hold(dir, &"primary_action_rt")
					EventBus.strum_triggered.emit(dir)
				elif _swallow_tool_until_release or _instrument_exit_grace_remaining > 0.0:
					_swallow_tool_until_release = true
				else:
					EventBus.tool_apply_triggered.emit()
			else:
				if _strum_hold_active and _strum_hold_source == &"primary_action_rt" and is_instrument_ready:
					_finish_strum_hold()
				else:
					_cancel_strum_hold()
				_primary_rt_pressed = false
				_swallow_tool_until_release = false

		&"strum_alt":
			if pressed:
				if is_instrument_ready:
					var alt_dir: StringName = get_cardinal_direction()
					_begin_strum_hold(alt_dir, &"strum_alt")
					EventBus.strum_triggered.emit(alt_dir)
			else:
				if _strum_hold_active and _strum_hold_source == &"strum_alt" and is_instrument_ready:
					_finish_strum_hold()

		&"cycle_active_song":
			if pressed and not is_cursor_ui_active():
				EventBus.cycle_song_requested.emit()

		&"mantle":
			if pressed and not is_instrument_ready:
				_mantle_buffer_remaining = MANTLE_BUFFER_SEC

		&"evade":
			if pressed and not is_instrument_ready:
				EventBus.evade_triggered.emit()

		&"ward_disrupt":
			if pressed and not is_instrument_ready:
				EventBus.ward_disrupt_triggered.emit()

		&"interact":
			if pressed:
				EventBus.interact_triggered.emit()

		&"folio_quick":
			if pressed:
				set_folio_quick_open(not is_folio_quick_open)

		&"folio_full":
			if pressed:
				set_folio_full_open(not is_folio_full_open)


func _begin_strum_hold(direction_id: StringName, source_action: StringName) -> void:
	_strum_hold_active = true
	_strum_hold_bloomed = false
	_strum_hold_elapsed = 0.0
	_strum_hold_direction = direction_id
	_strum_hold_source = source_action


func _finish_strum_hold() -> void:
	var held_dir: StringName = _strum_hold_direction
	var held_sec: float = _strum_hold_elapsed
	_cancel_strum_hold()
	EventBus.strum_released.emit(held_dir, held_sec, held_sec >= STRUM_HOLD_THRESHOLD_SEC)


func _cancel_strum_hold() -> void:
	_strum_hold_active = false
	_strum_hold_bloomed = false
	_strum_hold_elapsed = 0.0
	_strum_hold_direction = &""
	_strum_hold_source = &""


func is_strum_holding() -> bool:
	return _strum_hold_active


func get_strum_hold_progress() -> float:
	if not _strum_hold_active or STRUM_HOLD_THRESHOLD_SEC <= 0.0:
		return 0.0
	return clampf(_strum_hold_elapsed / STRUM_HOLD_THRESHOLD_SEC, 0.0, 1.0)


func set_folio_quick_open(open: bool) -> void:
	if is_folio_quick_open == open:
		return
	is_folio_quick_open = open
	EventBus.folio_quick_toggled.emit(is_folio_quick_open)


func set_folio_full_open(open: bool) -> void:
	if is_folio_full_open == open:
		return
	is_folio_full_open = open
	if is_folio_full_open:
		is_sprint_active = false
		# ADR-017: Full Folio clears the RMB hand-off latch; a latch-only brace (Q already released) exits cleanly.
		if _instrument_rmb_latched:
			_instrument_rmb_latched = false
			if not _instrument_key_held and not WorldState.toggle_instrument and is_instrument_ready:
				is_instrument_ready = false
				_on_instrument_ready_exited()
				EventBus.instrument_ready_changed.emit(false)
	_primary_rt_pressed = false
	_swallow_tool_until_release = false
	_cancel_strum_hold()
	var _erased_rt: bool = _action_pressed_state.erase(&"primary_action_rt")
	var _erased_cycle: bool = _action_pressed_state.erase(&"cycle_active_song")
	EventBus.folio_full_toggled.emit(is_folio_full_open)


func is_instrument_rmb_latched() -> bool:
	return _instrument_rmb_latched


func _on_instrument_ready_exited() -> void:
	_cancel_strum_hold()
	_instrument_exit_grace_remaining = INSTRUMENT_EXIT_GRACE_SEC
	if _primary_rt_pressed:
		_swallow_tool_until_release = true


func is_tool_swallowed() -> bool:
	return _swallow_tool_until_release or _instrument_exit_grace_remaining > 0.0


func has_mantle_buffered() -> bool:
	return _mantle_buffer_remaining > 0.0


func consume_mantle_buffered() -> bool:
	if _mantle_buffer_remaining > 0.0:
		_mantle_buffer_remaining = 0.0
		return true
	return false


func get_move_vector() -> Vector2:
	if is_modal_ui_active():
		return Vector2.ZERO
	if replay_mode:
		return _virtual_move
	return Input.get_vector(&"move_left", &"move_right", &"move_forward", &"move_back")


func get_effective_stride_gear(move_vec: Vector2) -> StrideGear:
	if is_folio_full_open:
		return StrideGear.STROLL
	if active_modality == Modality.GAMEPAD:
		var mag: float = move_vec.length()
		if mag <= 0.35:
			return StrideGear.STROLL
		if mag <= 0.80:
			return StrideGear.WALK
		return StrideGear.BRISK
	return kbm_stride_gear


func get_cardinal_direction() -> StringName:
	var vec: Vector2 = get_move_vector()
	if vec.length_squared() < 0.04:
		return &"NORTH"
	if absf(vec.x) > absf(vec.y):
		return &"EAST" if vec.x > 0.0 else &"WEST"
	return &"SOUTH" if vec.y > 0.0 else &"NORTH"


func consume_look_delta(delta: float) -> Vector2:
	if is_cursor_ui_active():
		_pending_mouse_look = Vector2.ZERO
		_virtual_look_delta = Vector2.ZERO
		return Vector2.ZERO
	var result: Vector2 = Vector2.ZERO
	if replay_mode:
		result = _virtual_look_delta
		_virtual_look_delta = Vector2.ZERO
	else:
		var stick_look: Vector2 = Input.get_vector(
			&"camera_look_left",
			&"camera_look_right",
			&"camera_look_up",
			&"camera_look_down"
		)
		result = _pending_mouse_look + (stick_look * STICK_LOOK_SPEED_RAD * delta)
		_pending_mouse_look = Vector2.ZERO

	if WorldState.invert_y:
		result.y = -result.y
	return result


## --- Virtual Replay Injection API (Layer 2 Harness) ---

func set_replay_mode(enabled: bool) -> void:
	replay_mode = enabled
	_virtual_move = Vector2.ZERO
	_virtual_look_delta = Vector2.ZERO


func set_virtual_move(vec: Vector2) -> void:
	_virtual_move = vec.limit_length(1.0)


func set_virtual_look_delta(delta_vec: Vector2) -> void:
	_virtual_look_delta = delta_vec


func set_virtual_stride_gear(gear: StrideGear) -> void:
	kbm_stride_gear = gear
	EventBus.stride_gear_changed.emit(int(kbm_stride_gear))


## --- Runtime Rebinding API (M0 Accessibility Baseline) ---

func _snapshot_default_bindings() -> void:
	_default_bindings.clear()
	for action_name: StringName in REBINDABLE_ACTIONS:
		if not InputMap.has_action(action_name):
			continue
		var snapshot: _BindingSnapshot = _BindingSnapshot.new()
		for ev: InputEvent in InputMap.action_get_events(action_name):
			snapshot.events.append(ev.duplicate() as InputEvent)
		_default_bindings[action_name] = snapshot


func rebind_action(action_name: StringName, new_event: InputEvent, replace_modality_only: bool = true) -> bool:
	if not InputMap.has_action(action_name) or new_event == null:
		return false

	var sanitized: InputEvent = new_event.duplicate() as InputEvent
	# Enforce ADR-004: never hardcode device ID 0, and clear modifier flags on rebound inputs
	sanitized.device = -1
	if sanitized is InputEventWithModifiers:
		var mod_event: InputEventWithModifiers = sanitized as InputEventWithModifiers
		mod_event.shift_pressed = false
		mod_event.alt_pressed = false
		mod_event.ctrl_pressed = false
		mod_event.meta_pressed = false

	var new_is_gamepad: bool = _is_gamepad_event(sanitized)
	var existing: Array[InputEvent] = InputMap.action_get_events(action_name)
	InputMap.action_erase_events(action_name)

	if replace_modality_only:
		for ev: InputEvent in existing:
			if _is_gamepad_event(ev) != new_is_gamepad:
				InputMap.action_add_event(action_name, ev)

	InputMap.action_add_event(action_name, sanitized)
	return true


func reset_bindings_to_default() -> void:
	for action_name: StringName in _default_bindings.keys():
		if not InputMap.has_action(action_name):
			continue
		InputMap.action_erase_events(action_name)
		var snapshot: _BindingSnapshot = _default_bindings[action_name]
		for ev: InputEvent in snapshot.events:
			InputMap.action_add_event(action_name, ev.duplicate() as InputEvent)


func get_action_binding_label(action_name: StringName) -> String:
	if not InputMap.has_action(action_name):
		return "Unbound"
	var labels: Array[String] = []
	for ev: InputEvent in InputMap.action_get_events(action_name):
		labels.append(ev.as_text())
	if labels.is_empty():
		return "Unbound"
	return " / ".join(labels)


func _is_gamepad_event(event: InputEvent) -> bool:
	return event is InputEventJoypadButton or event is InputEventJoypadMotion


func reset_for_test() -> void:
	active_modality = Modality.KBM
	kbm_stride_gear = StrideGear.WALK
	is_sprint_active = false
	is_gaze_active = false
	is_instrument_ready = false
	is_folio_quick_open = false
	is_folio_full_open = false
	is_capture_suspended = false
	_is_parley_active = false
	_is_craft_active = false
	_instrument_key_held = false
	_instrument_rmb_latched = false
	_primary_rt_pressed = false
	_swallow_tool_until_release = false
	_instrument_exit_grace_remaining = 0.0
	_mantle_buffer_remaining = 0.0
	_cancel_strum_hold()
	_pending_mouse_look = Vector2.ZERO
	_action_pressed_state.clear()
	replay_mode = false
	_virtual_move = Vector2.ZERO
	_virtual_look_delta = Vector2.ZERO
	reset_bindings_to_default()
