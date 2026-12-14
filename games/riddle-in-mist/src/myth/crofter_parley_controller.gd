class_name CrofterParleyController
extends Node

## Living Painterly Parley vignette controller for Old Mairi (ADR-013, SPEC.md §6.1, hearth_craft.html v2).
## Drives Contest_Parley camera state, organic breathing camera sway (~0.015 m / ~0.4 deg),
## continuous fireside idle rig animation (breathing torso, firelight glance, stirring arm — zero lip-sync),
## and Old Mairi's 3 plain-English dialogue beats with torn-vellum Folio & Satchel notifications.

signal open_craft_requested()

const SPEAKER_ID: StringName = &"old_mairi"
const SPEAKER_DISPLAY_NAME: String = "Old Mairi — Loch Mór Croft"

const MAX_SWAY_TRANSLATION_M: float = 0.015
const MAX_SWAY_ROTATION_DEG: float = 0.4

const MOTIF_CALLING_ID: StringName = &"motif_loch_mor_calling"
const MOTIF_UNBINDING_ID: StringName = &"motif_loch_mor_unbinding"
const RECIPE_CORD_ID: StringName = &"recipe_rowan_ash_cord"
const ITEM_TALLOW_ID: StringName = &"ing_mutton_tallow"
const ITEM_HEMP_ID: StringName = &"ing_braided_hemp"

const BEAT_TEXTS: Array[String] = [
	"Come in out of that wet wind, traveler—sit close to the peat fire. You've been down by Loch Mór, haven't you? Even the sheep stop dead at the white stones.",
	"Aye, the water-horse wears a false coat to lure folk off dry rock. Call it on your own terms, break its disguise with rowan-waxed rope, and play the quiet song that sends it down.",
	"I've marked both songs and the wax recipe in your book. Take this tallow and hemp from my shelf—mind the heat when you melt it, or you'll scorch the batch.",
]

const BEAT_0_CHOICES: Array[String] = [
	"The pond reflects stars under grey clouds.",
	"I stepped in the mud—something tried to pull me under.",
]
const BEAT_1_CHOICES: Array[String] = [
	"Teach me the songs and how to wax the rope.",
]
const BEAT_2_CHOICES: Array[String] = [
	"Step to the Hearthstone ->",
	"Replay Conversation",
]

var is_parley_active: bool = false
var current_beat_index: int = 0

var _camera_controller: CameraController = null
var _crofter_rig: Node3D = null
var _parley_elapsed_sec: float = 0.0
var _nod_burst_remaining: float = 0.0
var _lore_granted: bool = false
var _satchel_granted: bool = false
var _base_positions_by_id: Dictionary[int, Vector3] = {}
var _base_rotations_by_id: Dictionary[int, Vector3] = {}

## Built-in Storybook Bubble CanvasLayer UI
var _bubble_layer: CanvasLayer = null
var _speaker_label: Label = null
var _beat_counter_label: Label = null
var _body_label: Label = null
var _choices_container: HBoxContainer = null


func _ready() -> void:
	_build_storybook_ui()
	_refresh_ui()


func _process(delta: float) -> void:
	if not is_parley_active:
		return
	_parley_elapsed_sec += maxf(0.0, delta)
	if _nod_burst_remaining > 0.0:
		_nod_burst_remaining = maxf(0.0, _nod_burst_remaining - delta)
	if _crofter_rig != null and is_instance_valid(_crofter_rig):
		step_living_rig(_crofter_rig, _parley_elapsed_sec)


func set_camera_controller(camera_controller: CameraController) -> void:
	_camera_controller = camera_controller


func set_crofter_rig(rig_root: Node3D) -> void:
	_crofter_rig = rig_root


func start_parley(focus_pos: Vector3 = Vector3.ZERO) -> void:
	is_parley_active = true
	current_beat_index = 0
	_parley_elapsed_sec = 0.0
	_nod_burst_remaining = 0.0

	var resolved_focus: Vector3 = focus_pos
	if resolved_focus == Vector3.ZERO and _crofter_rig != null and is_instance_valid(_crofter_rig):
		resolved_focus = _crofter_rig.global_position

	if _camera_controller != null and is_instance_valid(_camera_controller):
		_camera_controller.set_contest_parley(true, resolved_focus)

	if _bubble_layer != null:
		_bubble_layer.visible = true
	_refresh_ui()
	EventBus.parley_started.emit(SPEAKER_ID)


func end_parley() -> void:
	if not is_parley_active:
		return
	is_parley_active = false
	if _bubble_layer != null:
		_bubble_layer.visible = false
	if _camera_controller != null and is_instance_valid(_camera_controller):
		_camera_controller.set_contest_parley(false)
	EventBus.parley_ended.emit(SPEAKER_ID)


func get_beat_count() -> int:
	return BEAT_TEXTS.size()


func get_current_beat_text() -> String:
	if current_beat_index < 0 or current_beat_index >= BEAT_TEXTS.size():
		return ""
	return BEAT_TEXTS[current_beat_index]


func get_current_choice_labels() -> Array[String]:
	match current_beat_index:
		0:
			return BEAT_0_CHOICES.duplicate()
		1:
			return BEAT_1_CHOICES.duplicate()
		2:
			return BEAT_2_CHOICES.duplicate()
		_:
			return []


func select_choice(choice_index: int) -> bool:
	if not is_parley_active:
		return false
	var choices: Array[String] = get_current_choice_labels()
	if choice_index < 0 or choice_index >= choices.size():
		return false

	_nod_burst_remaining = 0.65

	match current_beat_index:
		0:
			current_beat_index = 1
			_refresh_ui()
			return true
		1:
			_grant_songs_and_recipe()
			current_beat_index = 2
			_refresh_ui()
			return true
		2:
			if choice_index == 0:
				_grant_hearth_satchel_once()
				end_parley()
				open_craft_requested.emit()
				return true
			current_beat_index = 0
			_refresh_ui()
			return true
		_:
			return false


func compute_breathing_camera_offset(time_sec: float) -> Dictionary:
	var phase: float = time_sec * (TAU / 9.5)
	var tx: float = sin(phase) * 0.0095 + sin(phase * 1.7) * 0.0022
	var ty: float = cos(phase * 0.85) * 0.0070 + sin(phase * 2.1) * 0.0016
	var tz: float = sin(phase * 0.6) * 0.0032
	var translation: Vector3 = Vector3(tx, ty, tz)
	if translation.length() > MAX_SWAY_TRANSLATION_M:
		translation = translation.normalized() * MAX_SWAY_TRANSLATION_M

	var pitch_deg: float = sin(phase * 0.9) * 0.19
	var yaw_deg: float = cos(phase * 0.7) * 0.21
	var roll_deg: float = sin(phase * 1.15) * 0.24
	var rotation_deg: Vector3 = Vector3(pitch_deg, yaw_deg, roll_deg)
	if rotation_deg.length() > MAX_SWAY_ROTATION_DEG:
		rotation_deg = rotation_deg.normalized() * MAX_SWAY_ROTATION_DEG

	var rotation_rad: Vector3 = Vector3(
		deg_to_rad(rotation_deg.x),
		deg_to_rad(rotation_deg.y),
		deg_to_rad(rotation_deg.z)
	)
	return {
		"translation": translation,
		"rotation_deg": rotation_deg,
		"rotation_rad": rotation_rad,
	}


func step_living_rig(rig_root: Node3D, time_sec: float) -> void:
	if rig_root == null:
		return

	var torso: Node3D = _find_rig_part(rig_root, &"Torso")
	if torso != null:
		var base_pos: Vector3 = _get_or_cache_base_pos(torso)
		var base_rot: Vector3 = _get_or_cache_base_rot(torso)
		var breath_phase: float = time_sec * (TAU / 4.6)
		var breath_lift: float = (0.5 - 0.5 * cos(breath_phase)) * 0.018
		torso.position = base_pos + Vector3(0.0, breath_lift, 0.0)
		torso.rotation = base_rot + Vector3(0.0, 0.0, deg_to_rad(-0.6) * sin(breath_phase * 0.5))

	var head: Node3D = _find_rig_part(rig_root, &"Head")
	if head != null:
		var head_base_rot: Vector3 = _get_or_cache_base_rot(head)
		var glance_phase: float = time_sec * (TAU / 8.2)
		var glance_yaw: float = deg_to_rad(3.2) * sin(glance_phase)
		var glance_pitch: float = deg_to_rad(1.4) * sin(glance_phase * 0.5)
		var nod_pitch: float = 0.0
		if _nod_burst_remaining > 0.0:
			var nod_t: float = 1.0 - (_nod_burst_remaining / 0.65)
			nod_pitch = deg_to_rad(-6.0) * sin(clampf(nod_t, 0.0, 1.0) * PI)
		head.rotation = head_base_rot + Vector3(glance_pitch + nod_pitch, glance_yaw, 0.0)

	var stir_arm: Node3D = _find_rig_part(rig_root, &"StirArm")
	if stir_arm != null:
		var arm_base_rot: Vector3 = _get_or_cache_base_rot(stir_arm)
		var stir_phase: float = time_sec * (TAU / 3.2)
		var stir_pitch: float = deg_to_rad(5.5) * sin(stir_phase)
		var stir_yaw: float = deg_to_rad(4.0) * cos(stir_phase)
		stir_arm.rotation = arm_base_rot + Vector3(stir_pitch, stir_yaw, 0.0)


func get_bubble_canvas_layer() -> CanvasLayer:
	return _bubble_layer


func _grant_songs_and_recipe() -> void:
	var _u1: bool = WorldState.unlock_motif(MOTIF_CALLING_ID)
	var _u2: bool = WorldState.unlock_motif(MOTIF_UNBINDING_ID)
	if WorldState.active_song_id == &"":
		WorldState.set_active_song(MOTIF_CALLING_ID)
	var _ur: bool = WorldState.unlock_recipe(RECIPE_CORD_ID)

	if not _lore_granted:
		_lore_granted = true
		EventBus.folio_notification_requested.emit(
			"Book Updated",
			"Added Calling Song & Unbinding Song"
		)
		EventBus.folio_notification_requested.emit(
			"Recipe Added",
			"Rowan-Ash Waxed Cord (Page VI)"
		)


func _grant_hearth_satchel_once() -> void:
	if _satchel_granted:
		return
	_satchel_granted = true
	var _tallow_total: int = WorldState.add_item(ITEM_TALLOW_ID, 2)
	var _hemp_total: int = WorldState.add_item(ITEM_HEMP_ID, 1)
	EventBus.folio_notification_requested.emit(
		"Satchel Updated",
		"Received Mutton Tallow & Braided Hemp"
	)


func _find_rig_part(root: Node3D, part_name: StringName) -> Node3D:
	var direct: Node = root.get_node_or_null(NodePath(String(part_name)))
	if direct is Node3D:
		return direct as Node3D
	var nested: Node = root.find_child(String(part_name), true, false)
	if nested is Node3D:
		return nested as Node3D
	return null


func _get_or_cache_base_pos(node: Node3D) -> Vector3:
	var id: int = node.get_instance_id()
	if not _base_positions_by_id.has(id):
		_base_positions_by_id[id] = node.position
	return _base_positions_by_id[id]


func _get_or_cache_base_rot(node: Node3D) -> Vector3:
	var id: int = node.get_instance_id()
	if not _base_rotations_by_id.has(id):
		_base_rotations_by_id[id] = node.rotation
	return _base_rotations_by_id[id]


func _build_storybook_ui() -> void:
	if _bubble_layer != null:
		return

	_bubble_layer = CanvasLayer.new()
	_bubble_layer.name = "CrofterParleyBubble"
	_bubble_layer.layer = 19
	_bubble_layer.visible = false
	add_child(_bubble_layer)

	var anchor_root: Control = Control.new()
	anchor_root.set_anchors_preset(Control.PRESET_FULL_RECT)
	anchor_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_bubble_layer.add_child(anchor_root)

	var bubble_panel: PanelContainer = PanelContainer.new()
	bubble_panel.name = "ParleyBubblePanel"
	bubble_panel.anchor_left = 0.04
	bubble_panel.anchor_right = 0.56
	bubble_panel.anchor_top = 0.68
	bubble_panel.anchor_bottom = 0.94
	var bubble_style: StyleBoxFlat = StyleBoxFlat.new()
	bubble_style.bg_color = Color(0.90, 0.84, 0.72, 0.96)
	bubble_style.border_color = Color(0.45, 0.28, 0.14, 0.72)
	bubble_style.border_width_left = 2
	bubble_style.border_width_top = 2
	bubble_style.border_width_right = 2
	bubble_style.border_width_bottom = 2
	bubble_style.corner_radius_top_left = 5
	bubble_style.corner_radius_top_right = 14
	bubble_style.corner_radius_bottom_right = 8
	bubble_style.corner_radius_bottom_left = 5
	bubble_style.content_margin_left = 22
	bubble_style.content_margin_right = 22
	bubble_style.content_margin_top = 16
	bubble_style.content_margin_bottom = 16
	bubble_panel.add_theme_stylebox_override(&"panel", bubble_style)
	anchor_root.add_child(bubble_panel)

	var vbox: VBoxContainer = VBoxContainer.new()
	vbox.add_theme_constant_override(&"separation", 10)
	bubble_panel.add_child(vbox)

	var header: HBoxContainer = HBoxContainer.new()
	vbox.add_child(header)

	_speaker_label = Label.new()
	_speaker_label.text = SPEAKER_DISPLAY_NAME.to_upper()
	_speaker_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_speaker_label.add_theme_color_override(&"font_color", Color(0.59, 0.24, 0.11, 1.0))
	header.add_child(_speaker_label)

	_beat_counter_label = Label.new()
	_beat_counter_label.text = "1 / 3"
	_beat_counter_label.add_theme_color_override(&"font_color", Color(0.59, 0.24, 0.11, 1.0))
	header.add_child(_beat_counter_label)

	_body_label = Label.new()
	_body_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_body_label.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_body_label.add_theme_font_size_override(&"font_size", 16)
	_body_label.add_theme_color_override(&"font_color", Color(0.16, 0.12, 0.09, 1.0))
	vbox.add_child(_body_label)

	_choices_container = HBoxContainer.new()
	_choices_container.add_theme_constant_override(&"separation", 10)
	vbox.add_child(_choices_container)


func _refresh_ui() -> void:
	if _bubble_layer == null:
		return
	_beat_counter_label.text = "%d / %d" % [current_beat_index + 1, BEAT_TEXTS.size()]
	_body_label.text = "\"%s\"" % get_current_beat_text()

	for child: Node in _choices_container.get_children():
		child.queue_free()

	var choices: Array[String] = get_current_choice_labels()
	for idx: int in range(choices.size()):
		var btn: Button = Button.new()
		btn.text = choices[idx]
		var _e: int = btn.pressed.connect(_on_choice_button_pressed.bind(idx))
		_choices_container.add_child(btn)


func _on_choice_button_pressed(choice_index: int) -> void:
	var _ok: bool = select_choice(choice_index)
