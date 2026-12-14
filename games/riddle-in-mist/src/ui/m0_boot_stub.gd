extends Control

## Temporary M0.1 launch stub displaying live InputRouter diagnostics
## so the user can manually verify Gamepad/KB+M parity, release safety,
## accessibility toggles, and action rebinding before M0.2 adds the 3D hill.

var _last_verb: String = "(none)"

@onready var _readout: Label = $Margin/VBox/ReadoutLabel


func _ready() -> void:
	var _e1: int = EventBus.strum_triggered.connect(_on_strum)
	var _e2: int = EventBus.tool_apply_triggered.connect(_on_tool_apply)
	var _e3: int = EventBus.evade_triggered.connect(_on_evade)
	var _e4: int = EventBus.ward_disrupt_triggered.connect(_on_ward)
	var _e5: int = EventBus.interact_triggered.connect(_on_interact)


func _process(_delta: float) -> void:
	if get_tree().paused:
		return
	var move_vec: Vector2 = InputRouter.get_move_vector()
	var gear: InputRouter.StrideGear = InputRouter.get_effective_stride_gear(move_vec)
	var gear_name: String = ["STROLL (1.5 m/s)", "WALK (3.2 m/s)", "BRISK (4.6 m/s)"][int(gear)]
	var modality_name: String = "GAMEPAD" if InputRouter.active_modality == InputRouter.Modality.GAMEPAD else "KB+M"

	_readout.text = (
		"M0.1 Input & Strict-Typing Verification Stub\n"
		+ "Press Esc / Start to open True Pause (Accessibility + Rebinding)\n\n"
		+ "Modality: %s\n" % modality_name
		+ "Move Vector: (%.2f, %.2f) | Stride Gear: %s\n" % [move_vec.x, move_vec.y, gear_name]
		+ "Sprint: %s | Listening Gaze: %s | Instrument Ready (Braced): %s\n" % [
			str(InputRouter.is_sprint_active),
			str(InputRouter.is_gaze_active),
			str(InputRouter.is_instrument_ready),
		]
		+ "RT/LMB Release-Safety Swallowed: %s | Mantle Buffered: %s\n" % [
			str(InputRouter.is_tool_swallowed()),
			str(InputRouter.has_mantle_buffered()),
		]
		+ "Accessibility: InvertY=%s, ToggleSprint=%s, ToggleGaze=%s, ToggleInstrument=%s\n" % [
			str(WorldState.invert_y),
			str(WorldState.toggle_sprint),
			str(WorldState.toggle_gaze),
			str(WorldState.toggle_instrument),
		]
		+ "Active Difficulty: %s (Max Vitality Hits: %d)\n" % [
			WorldState.difficulty_config.display_name,
			WorldState.difficulty_config.max_vitality_hits,
		]
		+ "Last Verb Event: %s" % _last_verb
	)


func _on_strum(direction_id: StringName) -> void:
	_last_verb = "STRUM (%s)" % String(direction_id)


func _on_tool_apply() -> void:
	_last_verb = "GUIDED TOOL APPLY"


func _on_evade() -> void:
	_last_verb = "EVADE STEP"


func _on_ward() -> void:
	_last_verb = "WARD-DISRUPT"


func _on_interact() -> void:
	_last_verb = "INTERACT / CONFIRM"
