extends GutTest

var _strum_count: int = 0
var _tool_apply_count: int = 0
var _evade_count: int = 0
var _last_strum_dir: StringName = &""


func before_each() -> void:
	get_tree().paused = false
	WorldState.reset_for_test()
	InputRouter.reset_for_test()
	_strum_count = 0
	_tool_apply_count = 0
	_evade_count = 0
	_last_strum_dir = &""
	if not EventBus.strum_triggered.is_connected(_on_strum):
		var _e1: int = EventBus.strum_triggered.connect(_on_strum)
	if not EventBus.tool_apply_triggered.is_connected(_on_tool_apply):
		var _e2: int = EventBus.tool_apply_triggered.connect(_on_tool_apply)
	if not EventBus.evade_triggered.is_connected(_on_evade):
		var _e3: int = EventBus.evade_triggered.connect(_on_evade)


func after_each() -> void:
	get_tree().paused = false
	if EventBus.strum_triggered.is_connected(_on_strum):
		EventBus.strum_triggered.disconnect(_on_strum)
	if EventBus.tool_apply_triggered.is_connected(_on_tool_apply):
		EventBus.tool_apply_triggered.disconnect(_on_tool_apply)
	if EventBus.evade_triggered.is_connected(_on_evade):
		EventBus.evade_triggered.disconnect(_on_evade)
	InputRouter.reset_for_test()
	WorldState.reset_for_test()


func _on_strum(direction_id: StringName) -> void:
	_strum_count += 1
	_last_strum_dir = direction_id


func _on_tool_apply() -> void:
	_tool_apply_count += 1


func _on_evade() -> void:
	_evade_count += 1


func test_modality_switches_dynamically_with_non_zero_gamepad_device_id() -> void:
	assert_eq(InputRouter.active_modality, InputRouter.Modality.KBM)

	var joy_btn: InputEventJoypadButton = InputEventJoypadButton.new()
	joy_btn.device = 3
	joy_btn.button_index = JOY_BUTTON_A
	joy_btn.pressed = true
	InputRouter._input(joy_btn)
	assert_eq(InputRouter.active_modality, InputRouter.Modality.GAMEPAD)

	var key_ev: InputEventKey = InputEventKey.new()
	key_ev.physical_keycode = KEY_W
	key_ev.pressed = true
	InputRouter._input(key_ev)
	assert_eq(InputRouter.active_modality, InputRouter.Modality.KBM)


func test_kbm_mouse_wheel_stride_gears_clamp_cleanly() -> void:
	assert_eq(InputRouter.kbm_stride_gear, InputRouter.StrideGear.WALK)
	InputRouter.shift_kbm_stride_gear(1)
	assert_eq(InputRouter.kbm_stride_gear, InputRouter.StrideGear.BRISK)
	InputRouter.shift_kbm_stride_gear(1)
	assert_eq(InputRouter.kbm_stride_gear, InputRouter.StrideGear.BRISK)
	InputRouter.shift_kbm_stride_gear(-1)
	assert_eq(InputRouter.kbm_stride_gear, InputRouter.StrideGear.WALK)
	InputRouter.shift_kbm_stride_gear(-1)
	assert_eq(InputRouter.kbm_stride_gear, InputRouter.StrideGear.STROLL)
	InputRouter.shift_kbm_stride_gear(-1)
	assert_eq(InputRouter.kbm_stride_gear, InputRouter.StrideGear.STROLL)


func test_gamepad_analog_deflection_maps_to_three_stride_gears() -> void:
	InputRouter.active_modality = InputRouter.Modality.GAMEPAD
	assert_eq(InputRouter.get_effective_stride_gear(Vector2(0.0, -0.25)), InputRouter.StrideGear.STROLL)
	assert_eq(InputRouter.get_effective_stride_gear(Vector2(0.0, -0.60)), InputRouter.StrideGear.WALK)
	assert_eq(InputRouter.get_effective_stride_gear(Vector2(0.0, -0.95)), InputRouter.StrideGear.BRISK)


func test_lt_gaze_and_lb_instrument_remain_strictly_independent() -> void:
	InputRouter.process_action_state(&"listening_gaze", true)
	assert_true(InputRouter.is_gaze_active)
	assert_false(InputRouter.is_instrument_ready)

	InputRouter.process_action_state(&"instrument_ready", true)
	assert_true(InputRouter.is_gaze_active)
	assert_true(InputRouter.is_instrument_ready)

	InputRouter.process_action_state(&"listening_gaze", false)
	assert_false(InputRouter.is_gaze_active)
	assert_true(InputRouter.is_instrument_ready)


func test_accessibility_toggles_and_invert_y() -> void:
	WorldState.set_accessibility_toggle(&"toggle_sprint", true)
	InputRouter.process_action_state(&"sprint", true)
	InputRouter.process_action_state(&"sprint", false)
	assert_true(InputRouter.is_sprint_active, "Toggle Sprint must remain active after key release")
	InputRouter.process_action_state(&"sprint", true)
	assert_false(InputRouter.is_sprint_active, "Second press must deactivate Toggle Sprint")

	WorldState.set_accessibility_toggle(&"toggle_gaze", true)
	InputRouter.process_action_state(&"listening_gaze", true)
	InputRouter.process_action_state(&"listening_gaze", false)
	assert_true(InputRouter.is_gaze_active)

	WorldState.set_accessibility_toggle(&"toggle_instrument", true)
	InputRouter.process_action_state(&"instrument_ready", true)
	InputRouter.process_action_state(&"instrument_ready", false)
	assert_true(InputRouter.is_instrument_ready)

	InputRouter.set_replay_mode(true)
	InputRouter.set_virtual_look_delta(Vector2(1.0, 2.0))
	assert_almost_eq(InputRouter.consume_look_delta(0.016).y, 2.0, 0.001)

	WorldState.set_accessibility_toggle(&"invert_y", true)
	InputRouter.set_virtual_look_delta(Vector2(1.0, 2.0))
	assert_almost_eq(InputRouter.consume_look_delta(0.016).y, -2.0, 0.001)


func test_release_safety_swallows_held_rt_across_instrument_exit() -> void:
	InputRouter.process_action_state(&"instrument_ready", true)
	InputRouter.process_action_state(&"primary_action_rt", true)
	assert_eq(_strum_count, 1)
	assert_eq(_tool_apply_count, 0)

	# Release LB/Q while RT/LMB is still physically held
	InputRouter.process_action_state(&"instrument_ready", false)
	assert_false(InputRouter.is_instrument_ready)
	assert_true(InputRouter.is_tool_swallowed(), "Held RT/LMB must stay swallowed after Instrument Mode exit")

	# Even after grace window elapses, held button must NOT misfire tool apply
	InputRouter.step_timers(0.20)
	assert_true(InputRouter.is_tool_swallowed())
	assert_eq(_tool_apply_count, 0)

	# Physical button-up clears the latch
	InputRouter.process_action_state(&"primary_action_rt", false)
	assert_false(InputRouter.is_tool_swallowed())

	# Fresh press outside Instrument Mode now fires Guided Tool Application cleanly
	InputRouter.process_action_state(&"primary_action_rt", true)
	assert_eq(_tool_apply_count, 1)


func test_release_safety_swallows_trailing_80ms_press_after_instrument_exit() -> void:
	InputRouter.process_action_state(&"instrument_ready", true)
	InputRouter.process_action_state(&"instrument_ready", false)

	# Press within 80ms trailing window -> must be swallowed
	InputRouter.step_timers(0.04)
	InputRouter.process_action_state(&"primary_action_rt", true)
	assert_eq(_tool_apply_count, 0, "Trailing press inside 80ms exit window must not misfire tool apply")
	InputRouter.process_action_state(&"primary_action_rt", false)

	# Wait past remaining grace window -> fresh press succeeds
	InputRouter.step_timers(0.10)
	InputRouter.process_action_state(&"primary_action_rt", true)
	assert_eq(_tool_apply_count, 1)


func test_mantle_input_buffer_150ms_and_braced_guard() -> void:
	InputRouter.process_action_state(&"mantle", true)
	assert_true(InputRouter.has_mantle_buffered())
	InputRouter.step_timers(0.10)
	assert_true(InputRouter.consume_mantle_buffered(), "Mantle buffer should still be valid at 100ms")
	assert_false(InputRouter.consume_mantle_buffered(), "Consuming buffer must clear it")

	InputRouter.process_action_state(&"mantle", true)
	InputRouter.step_timers(0.16)
	assert_false(InputRouter.consume_mantle_buffered(), "Mantle buffer must expire after 150ms")

	# While braced in Instrument Mode, mantle press must not buffer
	InputRouter.process_action_state(&"instrument_ready", true)
	InputRouter.process_action_state(&"mantle", true)
	assert_false(InputRouter.has_mantle_buffered())


func test_rebind_action_preserves_other_modality_and_resets_cleanly() -> void:
	var new_key: InputEventKey = InputEventKey.new()
	new_key.device = 0
	new_key.physical_keycode = KEY_V
	new_key.shift_pressed = true
	new_key.alt_pressed = true
	new_key.ctrl_pressed = true
	new_key.meta_pressed = true
	var ok: bool = InputRouter.rebind_action(&"evade", new_key, true)
	assert_true(ok)

	var events: Array[InputEvent] = InputMap.action_get_events(&"evade")
	var found_v: bool = false
	var found_gamepad: bool = false
	for ev: InputEvent in events:
		assert_eq(ev.device, -1, "Rebound events must sanitize device ID to -1")
		if ev is InputEventKey and (ev as InputEventKey).physical_keycode == KEY_V:
			var bound_key: InputEventKey = ev as InputEventKey
			assert_false(bound_key.shift_pressed, "Rebound event must clear shift_pressed")
			assert_false(bound_key.alt_pressed, "Rebound event must clear alt_pressed")
			assert_false(bound_key.ctrl_pressed, "Rebound event must clear ctrl_pressed")
			assert_false(bound_key.meta_pressed, "Rebound event must clear meta_pressed")
			found_v = true
		if ev is InputEventJoypadButton:
			found_gamepad = true

	assert_true(found_v, "New KB binding KEY_V must be present")
	assert_true(found_gamepad, "Gamepad binding must be preserved when rebinding KB")

	InputRouter.reset_bindings_to_default()
	var restored: Array[InputEvent] = InputMap.action_get_events(&"evade")
	var found_c: bool = false
	for ev: InputEvent in restored:
		if ev is InputEventKey and (ev as InputEventKey).physical_keycode == KEY_C:
			found_c = true
	assert_true(found_c, "Reset defaults must restore original evade binding (KEY_C)")


func test_shift_chorded_mantle_and_evade_register_via_input() -> void:
	var shift_space: InputEventKey = InputEventKey.new()
	shift_space.physical_keycode = KEY_SPACE
	shift_space.shift_pressed = true
	shift_space.pressed = true
	InputRouter._input(shift_space)
	assert_true(InputRouter.has_mantle_buffered(), "Shift+Space must buffer Mantle")

	var shift_c: InputEventKey = InputEventKey.new()
	shift_c.physical_keycode = KEY_C
	shift_c.shift_pressed = true
	shift_c.pressed = true
	InputRouter._input(shift_c)
	assert_eq(_evade_count, 1, "Shift+C must trigger Evade Step")


func test_left_alt_with_alt_modifier_flag_triggers_evade_via_input() -> void:
	var left_alt: InputEventKey = InputEventKey.new()
	left_alt.physical_keycode = KEY_ALT
	left_alt.location = KEY_LOCATION_LEFT
	left_alt.alt_pressed = true
	left_alt.pressed = true
	InputRouter._input(left_alt)
	assert_eq(_evade_count, 1, "Left Alt with alt_pressed=true must trigger Evade Step")


func test_analog_rt_and_lt_trigger_ramps_deduplicate_edges() -> void:
	# 1. Analog RT ramp inside Instrument Mode -> exactly 1 strum_triggered
	InputRouter.process_action_state(&"instrument_ready", true)
	for axis_val: float in [0.4, 0.6, 0.9, 0.2, 0.0]:
		var rt_ev: InputEventJoypadMotion = InputEventJoypadMotion.new()
		rt_ev.device = 2
		rt_ev.axis = JOY_AXIS_TRIGGER_RIGHT
		rt_ev.axis_value = axis_val
		InputRouter._input(rt_ev)
	assert_eq(_strum_count, 1, "Analog RT ramp must emit exactly 1 strum_triggered")
	assert_eq(_tool_apply_count, 0)

	# Exit Instrument Mode and let 80ms grace expire
	InputRouter.process_action_state(&"instrument_ready", false)
	InputRouter.step_timers(0.10)

	# 2. Analog RT ramp outside Instrument Mode -> exactly 1 tool_apply_triggered
	for axis_val: float in [0.4, 0.6, 0.9, 0.2, 0.0]:
		var rt_ev: InputEventJoypadMotion = InputEventJoypadMotion.new()
		rt_ev.device = 2
		rt_ev.axis = JOY_AXIS_TRIGGER_RIGHT
		rt_ev.axis_value = axis_val
		InputRouter._input(rt_ev)
	assert_eq(_tool_apply_count, 1, "Analog RT ramp must emit exactly 1 tool_apply_triggered")

	# 3. Analog LT ramp with toggle_gaze = true -> toggles is_gaze_active exactly once
	WorldState.set_accessibility_toggle(&"toggle_gaze", true)
	assert_false(InputRouter.is_gaze_active)
	for axis_val: float in [0.4, 0.7, 1.0, 0.1]:
		var lt_ev: InputEventJoypadMotion = InputEventJoypadMotion.new()
		lt_ev.device = 2
		lt_ev.axis = JOY_AXIS_TRIGGER_LEFT
		lt_ev.axis_value = axis_val
		InputRouter._input(lt_ev)
	assert_true(InputRouter.is_gaze_active, "Analog LT ramp with toggle_gaze must toggle gaze on exactly once")


func test_pause_clears_held_non_toggle_states() -> void:
	# Hold non-toggle sprint, listening_gaze, and instrument_ready via _input()
	var sprint_ev: InputEventKey = InputEventKey.new()
	sprint_ev.physical_keycode = KEY_SHIFT
	sprint_ev.location = KEY_LOCATION_LEFT
	sprint_ev.shift_pressed = true
	sprint_ev.pressed = true
	InputRouter._input(sprint_ev)

	var gaze_ev: InputEventMouseButton = InputEventMouseButton.new()
	gaze_ev.button_index = MOUSE_BUTTON_RIGHT
	gaze_ev.pressed = true
	InputRouter._input(gaze_ev)

	var inst_ev: InputEventKey = InputEventKey.new()
	inst_ev.physical_keycode = KEY_Q
	inst_ev.pressed = true
	InputRouter._input(inst_ev)

	assert_true(InputRouter.is_sprint_active)
	assert_true(InputRouter.is_gaze_active)
	assert_true(InputRouter.is_instrument_ready)

	# Trigger True Pause via Escape -> must clear all held non-toggle states cleanly
	var esc_ev: InputEventKey = InputEventKey.new()
	esc_ev.physical_keycode = KEY_ESCAPE
	esc_ev.pressed = true
	InputRouter._input(esc_ev)

	assert_true(get_tree().paused)
	assert_false(InputRouter.is_sprint_active, "Pause must clear held non-toggle sprint")
	assert_false(InputRouter.is_gaze_active, "Pause must clear held non-toggle gaze")
	assert_false(InputRouter.is_instrument_ready, "Pause must clear held non-toggle instrument_ready")

	# Resume cleanly
	get_tree().paused = false
	EventBus.pause_toggled.emit(false)


func test_parley_craft_and_full_folio_gate_camera_look_and_modal_actions() -> void:
	# 1. Parley freezes mouse look, stick look, and movement so clicking choices never spins the camera
	EventBus.parley_started.emit(&"old_mairi")
	assert_true(InputRouter.is_modal_ui_active())
	assert_true(InputRouter.is_cursor_ui_active())

	var mouse_move: InputEventMouseMotion = InputEventMouseMotion.new()
	mouse_move.relative = Vector2(80.0, -45.0)
	InputRouter._input(mouse_move)
	assert_eq(InputRouter.consume_look_delta(0.016), Vector2.ZERO, "Camera must not move from mouse motion during Parley")

	var lmb: InputEventMouseButton = InputEventMouseButton.new()
	lmb.button_index = MOUSE_BUTTON_LEFT
	lmb.pressed = true
	InputRouter._input(lmb)
	assert_eq(_tool_apply_count, 0, "Clicking dialogue buttons during Parley must not fire tool_apply_triggered")

	EventBus.parley_ended.emit(&"old_mairi")
	assert_false(InputRouter.is_modal_ui_active())

	# 2. Hearth-Craft freezes mouse look and blocks Space from buffering Mantle
	EventBus.hearth_craft_started.emit(&"recipe_rowan_ash_cord")
	assert_true(InputRouter.is_modal_ui_active())
	InputRouter._input(mouse_move)
	assert_eq(InputRouter.consume_look_delta(0.016), Vector2.ZERO, "Camera must not move from mouse motion during Hearth-Craft")

	var space_ev: InputEventKey = InputEventKey.new()
	space_ev.physical_keycode = KEY_SPACE
	space_ev.pressed = true
	InputRouter._input(space_ev)
	assert_false(InputRouter.has_mantle_buffered(), "Space during Hearth-Craft must not buffer Mantle")

	EventBus.hearth_craft_ended.emit(&"recipe_rowan_ash_cord")
	assert_false(InputRouter.is_modal_ui_active())

	# 3. Full Folio Spread freezes camera look & tool-apply clicks while preserving non-pausing Stroll
	InputRouter.set_folio_full_open(true)
	assert_true(InputRouter.is_cursor_ui_active())
	assert_false(InputRouter.is_modal_ui_active())
	InputRouter._input(mouse_move)
	assert_eq(InputRouter.consume_look_delta(0.016), Vector2.ZERO, "Camera must not spin while clicking inside Full Folio")
	InputRouter._input(lmb)
	assert_eq(_tool_apply_count, 0, "Clicking inside Full Folio must not misfire tool_apply_triggered")
	InputRouter.set_folio_full_open(false)


## --- ADR-017: KB+M Q -> Hold RMB Braced Hand-Off ---

var _strum_release_holds: Array[bool] = []
var _instrument_false_emits: int = 0


func _on_strum_released_017(_dir: StringName, _held_sec: float, is_hold: bool) -> void:
	_strum_release_holds.append(is_hold)


func _on_instrument_ready_changed_017(is_ready: bool) -> void:
	if not is_ready:
		_instrument_false_emits += 1


func _press_key(keycode: Key, pressed: bool) -> void:
	var ev: InputEventKey = InputEventKey.new()
	ev.physical_keycode = keycode
	ev.pressed = pressed
	InputRouter._input(ev)


func _press_mouse(button: MouseButton, pressed: bool) -> void:
	var ev: InputEventMouseButton = InputEventMouseButton.new()
	ev.button_index = button
	ev.pressed = pressed
	InputRouter._input(ev)


func _latch_q_then_rmb_and_release_q() -> void:
	InputRouter.process_action_state(&"instrument_ready", true)
	InputRouter.process_action_state(&"listening_gaze", true)
	InputRouter.process_action_state(&"instrument_ready", false)


func test_kbm_q_then_hold_rmb_stays_braced_strums_and_exits_with_release_safety() -> void:
	_strum_release_holds.clear()
	_instrument_false_emits = 0
	var _c1: int = EventBus.strum_released.connect(_on_strum_released_017)
	var _c2: int = EventBus.instrument_ready_changed.connect(_on_instrument_ready_changed_017)

	# 1. Real KB+M events: Hold Q -> Hold RMB -> Release Q
	_press_key(KEY_Q, true)
	assert_true(InputRouter.is_instrument_ready)
	_press_mouse(MOUSE_BUTTON_RIGHT, true)
	assert_true(InputRouter.is_instrument_rmb_latched(), "RMB while Q is held must latch braced stance")
	assert_false(InputRouter.is_gaze_active, "RMB hand-off must suppress Listening Gaze")
	_press_key(KEY_Q, false)
	assert_true(InputRouter.is_instrument_ready, "Releasing Q while RMB-latched must stay braced")
	assert_false(InputRouter.is_gaze_active)
	assert_eq(_instrument_false_emits, 0, "No instrument exit may fire while latched")

	# 2. Left hand is free: WASD selects direction, LMB Tap / Hold strums
	InputRouter.set_replay_mode(true)
	InputRouter.set_virtual_move(Vector2(1.0, 0.0))
	InputRouter.process_action_state(&"primary_action_rt", true)
	assert_eq(_strum_count, 1)
	assert_eq(_last_strum_dir, &"EAST", "WASD (D) must select EAST while latched")
	InputRouter.step_timers(0.40)
	InputRouter.process_action_state(&"primary_action_rt", false)
	InputRouter.set_virtual_move(Vector2(0.0, 1.0))
	InputRouter.process_action_state(&"primary_action_rt", true)
	assert_eq(_last_strum_dir, &"SOUTH")
	InputRouter.step_timers(0.10)
	InputRouter.process_action_state(&"primary_action_rt", false)
	assert_eq(_strum_release_holds.size(), 2)
	assert_true(_strum_release_holds[0], "0.40 s LMB must register as Hold / Let Ring")
	assert_false(_strum_release_holds[1], "0.10 s LMB must register as Quick Tap")
	assert_eq(_tool_apply_count, 0)

	# 3. Hold LMB, release RMB -> exits braced stance cleanly with LMB swallowed until release
	InputRouter.process_action_state(&"primary_action_rt", true)
	assert_eq(_strum_count, 3)
	InputRouter.process_action_state(&"listening_gaze", false)
	assert_false(InputRouter.is_instrument_ready, "Releasing RMB with Q up must exit braced stance")
	assert_false(InputRouter.is_instrument_rmb_latched())
	assert_false(InputRouter.is_gaze_active, "RMB release must not leak a Gaze state")
	assert_eq(_instrument_false_emits, 1, "instrument_ready_changed(false) must emit exactly once")
	assert_true(InputRouter.is_tool_swallowed(), "Held LMB must stay swallowed after RMB-latch exit")
	InputRouter.step_timers(0.20)
	assert_true(InputRouter.is_tool_swallowed())
	assert_eq(_tool_apply_count, 0)
	InputRouter.process_action_state(&"primary_action_rt", false)
	assert_false(InputRouter.is_tool_swallowed())
	InputRouter.process_action_state(&"primary_action_rt", true)
	assert_eq(_tool_apply_count, 1, "Fresh LMB after exit fires Guided Tool Application")

	EventBus.strum_released.disconnect(_on_strum_released_017)
	EventBus.instrument_ready_changed.disconnect(_on_instrument_ready_changed_017)


func test_rmb_latch_keeps_q_held_brace_and_preserves_normal_gaze_toggle_and_gamepad() -> void:
	# Releasing RMB while Q is still held keeps the classic Hold-Q brace alive
	InputRouter.process_action_state(&"instrument_ready", true)
	InputRouter.process_action_state(&"listening_gaze", true)
	InputRouter.process_action_state(&"listening_gaze", false)
	assert_true(InputRouter.is_instrument_ready, "Q still held must keep brace after RMB release")
	assert_false(InputRouter.is_gaze_active)
	InputRouter.process_action_state(&"instrument_ready", false)
	assert_false(InputRouter.is_instrument_ready)

	# Normal RMB (Q not held) is plain Listening Gaze
	InputRouter.process_action_state(&"listening_gaze", true)
	assert_true(InputRouter.is_gaze_active, "RMB without Q must remain normal Listening Gaze")
	assert_false(InputRouter.is_instrument_rmb_latched())
	InputRouter.process_action_state(&"listening_gaze", false)
	assert_false(InputRouter.is_gaze_active)

	# Gamepad LB + LT stays strictly independent (no latch)
	InputRouter.active_modality = InputRouter.Modality.GAMEPAD
	InputRouter.process_action_state(&"instrument_ready", true)
	InputRouter.process_action_state(&"listening_gaze", true)
	assert_true(InputRouter.is_gaze_active, "Gamepad LT while LB held must stay Listening Gaze")
	assert_false(InputRouter.is_instrument_rmb_latched())
	InputRouter.process_action_state(&"instrument_ready", false)
	assert_false(InputRouter.is_instrument_ready, "Gamepad LB release must exit immediately")
	InputRouter.process_action_state(&"listening_gaze", false)

	# toggle_instrument == true: no latch, RMB stays Gaze
	InputRouter.active_modality = InputRouter.Modality.KBM
	WorldState.set_accessibility_toggle(&"toggle_instrument", true)
	InputRouter.process_action_state(&"instrument_ready", true)
	InputRouter.process_action_state(&"instrument_ready", false)
	assert_true(InputRouter.is_instrument_ready)
	InputRouter.process_action_state(&"listening_gaze", true)
	assert_true(InputRouter.is_gaze_active, "Toggle Instrument mode must never latch RMB")
	assert_false(InputRouter.is_instrument_rmb_latched())


func test_rmb_latch_clears_on_pause_modal_ui_and_full_folio() -> void:
	# Pause (Esc)
	_latch_q_then_rmb_and_release_q()
	assert_true(InputRouter.is_instrument_rmb_latched())
	InputRouter.clear_held_states_on_pause()
	assert_false(InputRouter.is_instrument_rmb_latched(), "Pause must clear RMB latch")
	assert_false(InputRouter.is_instrument_ready, "Pause must exit latched brace")
	InputRouter.process_action_state(&"listening_gaze", false)
	assert_false(InputRouter.is_gaze_active)
	assert_false(InputRouter.is_instrument_ready)

	# Parley
	_latch_q_then_rmb_and_release_q()
	EventBus.parley_started.emit(&"old_mairi")
	assert_false(InputRouter.is_instrument_rmb_latched(), "Parley must clear RMB latch")
	assert_false(InputRouter.is_instrument_ready)
	EventBus.parley_ended.emit(&"old_mairi")

	# Hearth-Craft
	_latch_q_then_rmb_and_release_q()
	EventBus.hearth_craft_started.emit(&"recipe_rowan_ash_cord")
	assert_false(InputRouter.is_instrument_rmb_latched(), "Hearth-Craft must clear RMB latch")
	assert_false(InputRouter.is_instrument_ready)
	EventBus.hearth_craft_ended.emit(&"recipe_rowan_ash_cord")

	# Full Folio
	_latch_q_then_rmb_and_release_q()
	InputRouter.set_folio_full_open(true)
	assert_false(InputRouter.is_instrument_rmb_latched(), "Full Folio must clear RMB latch")
	assert_false(InputRouter.is_instrument_ready, "Latch-only brace must exit on Full Folio")
	InputRouter.set_folio_full_open(false)

	# reset_for_test clears both latches
	_latch_q_then_rmb_and_release_q()
	InputRouter.reset_for_test()
	assert_false(InputRouter.is_instrument_rmb_latched())
	assert_false(InputRouter.is_instrument_ready)
