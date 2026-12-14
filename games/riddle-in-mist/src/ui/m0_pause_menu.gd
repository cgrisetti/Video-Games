class_name M0PauseMenu
extends CanvasLayer

## Minimal M0 True Pause Menu (Esc / Start):
## Hosts ONLY the 4 M0 Accessibility Toggles and full Action Rebinding (SPEC.md §2.1).
## Strictly zero Save/Load UI or Folio UI in M0.

var _listening_action: StringName = &""
var _binding_buttons: Dictionary[StringName, Button] = {}

@onready var _invert_y_check: CheckButton = $RootControl/CenterPanel/Margin/VBox/AccessibilityBox/InvertYCheck
@onready var _toggle_sprint_check: CheckButton = $RootControl/CenterPanel/Margin/VBox/AccessibilityBox/ToggleSprintCheck
@onready var _toggle_gaze_check: CheckButton = $RootControl/CenterPanel/Margin/VBox/AccessibilityBox/ToggleGazeCheck
@onready var _toggle_instrument_check: CheckButton = $RootControl/CenterPanel/Margin/VBox/AccessibilityBox/ToggleInstrumentCheck
@onready var _bindings_list: VBoxContainer = $RootControl/CenterPanel/Margin/VBox/BindingsScroll/BindingsList
@onready var _status_label: Label = $RootControl/CenterPanel/Margin/VBox/StatusLabel
@onready var _reset_button: Button = $RootControl/CenterPanel/Margin/VBox/FooterButtons/ResetButton
@onready var _resume_button: Button = $RootControl/CenterPanel/Margin/VBox/FooterButtons/ResumeButton


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	visible = false
	_sync_accessibility_checks()
	_build_rebinding_rows()
	_connect_signals()


func _connect_signals() -> void:
	var _e1: int = EventBus.pause_toggled.connect(_on_pause_toggled)
	var _e2: int = _invert_y_check.toggled.connect(_on_invert_y_toggled)
	var _e3: int = _toggle_sprint_check.toggled.connect(_on_toggle_sprint_toggled)
	var _e4: int = _toggle_gaze_check.toggled.connect(_on_toggle_gaze_toggled)
	var _e5: int = _toggle_instrument_check.toggled.connect(_on_toggle_instrument_toggled)
	var _e6: int = _reset_button.pressed.connect(_on_reset_defaults_pressed)
	var _e7: int = _resume_button.pressed.connect(_on_resume_pressed)


func _on_pause_toggled(is_paused: bool) -> void:
	visible = is_paused
	_cancel_rebind_capture()
	if is_paused:
		_sync_accessibility_checks()
		_refresh_binding_labels()
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
		_resume_button.grab_focus()


func _sync_accessibility_checks() -> void:
	_invert_y_check.button_pressed = WorldState.invert_y
	_toggle_sprint_check.button_pressed = WorldState.toggle_sprint
	_toggle_gaze_check.button_pressed = WorldState.toggle_gaze
	_toggle_instrument_check.button_pressed = WorldState.toggle_instrument


func _build_rebinding_rows() -> void:
	for child: Node in _bindings_list.get_children():
		child.queue_free()
	_binding_buttons.clear()

	for action_name: StringName in InputRouter.REBINDABLE_ACTIONS:
		var row: HBoxContainer = HBoxContainer.new()
		row.size_flags_horizontal = Control.SIZE_EXPAND_FILL

		var name_label: Label = Label.new()
		name_label.text = String(action_name).replace("_", " ").capitalize()
		name_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		row.add_child(name_label)

		var bind_btn: Button = Button.new()
		bind_btn.custom_minimum_size = Vector2(300.0, 28.0)
		bind_btn.text = InputRouter.get_action_binding_label(action_name)
		var _err: int = bind_btn.pressed.connect(_begin_rebind_capture.bind(action_name))
		row.add_child(bind_btn)

		_bindings_list.add_child(row)
		_binding_buttons[action_name] = bind_btn


func _refresh_binding_labels() -> void:
	for action_name: StringName in _binding_buttons.keys():
		var btn: Button = _binding_buttons[action_name]
		if btn != null:
			btn.text = InputRouter.get_action_binding_label(action_name)


func _begin_rebind_capture(action_name: StringName) -> void:
	_listening_action = action_name
	InputRouter.is_capture_suspended = true
	_status_label.text = "Press a key, mouse button, or gamepad button for '%s' (Esc to cancel)..." % String(action_name)


func _cancel_rebind_capture() -> void:
	_listening_action = &""
	InputRouter.is_capture_suspended = false
	_status_label.text = "True Pause (M0): Accessibility & Action Rebinding"


func _input(event: InputEvent) -> void:
	if _listening_action == &"" or not visible:
		return

	if event is InputEventKey:
		var key_ev: InputEventKey = event as InputEventKey
		if not key_ev.pressed or key_ev.echo:
			return
		if key_ev.physical_keycode == KEY_ESCAPE:
			_cancel_rebind_capture()
			get_viewport().set_input_as_handled()
			return
		_apply_captured_rebind(key_ev)
		get_viewport().set_input_as_handled()
		return

	if event is InputEventMouseButton:
		var mb_ev: InputEventMouseButton = event as InputEventMouseButton
		if not mb_ev.pressed:
			return
		# Keep Mouse Wheel strictly reserved for KB+M 3-gear stride (ADR-004)
		if mb_ev.button_index == MOUSE_BUTTON_WHEEL_UP or mb_ev.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			_status_label.text = "Mouse Wheel is reserved for 3-gear stride shifting."
			get_viewport().set_input_as_handled()
			return
		_apply_captured_rebind(mb_ev)
		get_viewport().set_input_as_handled()
		return

	if event is InputEventJoypadButton:
		var jb_ev: InputEventJoypadButton = event as InputEventJoypadButton
		if not jb_ev.pressed:
			return
		_apply_captured_rebind(jb_ev)
		get_viewport().set_input_as_handled()
		return

	if event is InputEventJoypadMotion:
		var jm_ev: InputEventJoypadMotion = event as InputEventJoypadMotion
		if absf(jm_ev.axis_value) < 0.7:
			return
		var snapped: InputEventJoypadMotion = InputEventJoypadMotion.new()
		snapped.axis = jm_ev.axis
		snapped.axis_value = 1.0 if jm_ev.axis_value > 0.0 else -1.0
		_apply_captured_rebind(snapped)
		get_viewport().set_input_as_handled()


func _apply_captured_rebind(event: InputEvent) -> void:
	var target_action: StringName = _listening_action
	var _ok: bool = InputRouter.rebind_action(target_action, event, true)
	_cancel_rebind_capture()
	_refresh_binding_labels()
	_status_label.text = "Rebound '%s' -> %s" % [String(target_action), InputRouter.get_action_binding_label(target_action)]


func _on_invert_y_toggled(enabled: bool) -> void:
	WorldState.set_accessibility_toggle(&"invert_y", enabled)


func _on_toggle_sprint_toggled(enabled: bool) -> void:
	WorldState.set_accessibility_toggle(&"toggle_sprint", enabled)


func _on_toggle_gaze_toggled(enabled: bool) -> void:
	WorldState.set_accessibility_toggle(&"toggle_gaze", enabled)


func _on_toggle_instrument_toggled(enabled: bool) -> void:
	WorldState.set_accessibility_toggle(&"toggle_instrument", enabled)


func _on_reset_defaults_pressed() -> void:
	_cancel_rebind_capture()
	InputRouter.reset_bindings_to_default()
	_refresh_binding_labels()
	_status_label.text = "Bindings restored to Unified Input Matrix defaults."


func _on_resume_pressed() -> void:
	_cancel_rebind_capture()
	get_tree().paused = false
	EventBus.pause_toggled.emit(false)
