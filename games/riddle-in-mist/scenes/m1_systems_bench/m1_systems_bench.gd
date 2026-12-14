class_name M1SystemsBench
extends Node3D

## Self-contained M1.2 Whitebox Integration Bench (leaving m0_greybox_hill.tscn 100% untouched).
## Hosts Player + Camera + BracedInstrument + WayfarerFolio + VellumNotificationStack
## + Old Mairi Living Parley + Interactive Hearthstone + Mock Tarn Target within 6.5 m.

const INTERACT_RADIUS_M: float = 3.2
const HEARTH_PROXIMITY_M: float = 4.6
const MOCK_TARGET_ID: StringName = &"kelpie_loch_mor_mock"
const BENCH_DOMAIN_ID: StringName = &"loch_mor"

@onready var player: PlayerController = $PlayerGreybox
@onready var instrument_controller: BracedInstrumentController = $BracedInstrumentController
@onready var folio_controller: WayfarerFolioController = $WayfarerFolioController
@onready var hearth_station: HearthCraftStation = $HearthCraftStation
@onready var tool_applicator: GuidedToolApplicator = $GuidedToolApplicator
@onready var parley_controller: CrofterParleyController = $CrofterParleyController

@onready var mairi_rig: Node3D = $DomainCell/CroftZone/OldMairiRig
@onready var hearth_anchor: Node3D = $DomainCell/CroftZone/HearthStoneAnchor
@onready var forage_basket: Node3D = $DomainCell/CroftZone/ForageBasket
@onready var mock_target_mesh: MeshInstance3D = $DomainCell/TarnZone/MockKelpieTarget

var _prompt_layer: CanvasLayer = null
var _prompt_label: Label = null
var _status_label: Label = null
var _idle_time_sec: float = 0.0
var _was_in_hearth_zone: bool = false
var _last_event_text: String = "Speak with Old Mairi by the hearth, or press J / Tab to inspect your Folio."


func _ready() -> void:
	WorldState.active_domain_id = BENCH_DOMAIN_ID
	# Seed two starter observations so Quick Bookmark & Full Folio are immediately informative.
	var _c1: bool = WorldState.log_clue(&"clue_sheep_line")
	var _c2: bool = WorldState.log_clue(&"clue_pulled_under")
	WorldState.set_bookmarked_clue(&"clue_pulled_under")
	var _m1: bool = WorldState.unlock_motif(&"motif_loch_mor_calling")
	WorldState.set_active_song(&"motif_loch_mor_calling")

	if player != null:
		player.set_debug_readout_visible(false)
		tool_applicator.set_player_node(player)
		if instrument_controller != null:
			instrument_controller.set_emitter_node(player)
		if player.camera_controller != null:
			parley_controller.set_camera_controller(player.camera_controller)

	parley_controller.set_crofter_rig(mairi_rig)

	if mock_target_mesh != null:
		tool_applicator.register_target(
			MOCK_TARGET_ID,
			mock_target_mesh.global_position,
			&"rowan_ash_waxed_cord",
			BENCH_DOMAIN_ID,
			true,
			6.5
		)

	_build_bench_prompt_ui()
	_connect_signals()

	# Keep Quick Bookmark tucked by default (Tab / D-Pad Up toggles; Q / LB auto-peeks while braced).
	InputRouter.set_folio_quick_open(false)
	folio_controller.refresh_from_world_state()
	_sync_mouse_mode()


func _exit_tree() -> void:
	_disconnect_signals()


func _process(delta: float) -> void:
	_idle_time_sec += maxf(0.0, delta)

	# Keep Old Mairi subtly alive even before parley begins (breathing + stirring mug).
	if mairi_rig != null and not parley_controller.is_parley_active:
		parley_controller.step_living_rig(mairi_rig, _idle_time_sec)

	# Update WorldState.is_at_hearth cleanly when walking into/out of the warm hearth area.
	if player != null and hearth_anchor != null and not hearth_station.is_seated:
		var in_hearth: bool = player.global_position.distance_to(hearth_anchor.global_position) <= HEARTH_PROXIMITY_M
		if in_hearth != _was_in_hearth_zone:
			_was_in_hearth_zone = in_hearth
			folio_controller.set_hearth_state(in_hearth)

	_sync_mouse_mode()
	if _prompt_layer != null:
		_prompt_layer.visible = not (parley_controller.is_parley_active or hearth_station.is_seated)
	_update_prompt_text()


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey:
		var key_ev: InputEventKey = event as InputEventKey
		if not key_ev.pressed or key_ev.echo:
			return
		match key_ev.physical_keycode:
			KEY_F1:
				var next_hazard: bool = not WorldState.is_in_hazard
				folio_controller.set_hazard_state(next_hazard)
				_last_event_text = "Hazard auto-tuck toggled: %s" % ("ON (Quick Bookmark tucked)" if next_hazard else "OFF")
			KEY_F2:
				var next_chilled: bool = not WorldState.is_chilled_soaked
				WorldState.set_chilled_soaked(next_chilled)
				_last_event_text = "Chilled/Soaked set to: %s (Sit at Hearthstone to clear)" % str(next_chilled)
			KEY_F3:
				_grant_forage_bundle_and_refresh_hearth()


func _connect_signals() -> void:
	if not EventBus.interact_triggered.is_connected(_on_interact_triggered):
		var _e1: int = EventBus.interact_triggered.connect(_on_interact_triggered)
	if not parley_controller.open_craft_requested.is_connected(_on_open_craft_requested):
		var _e2: int = parley_controller.open_craft_requested.connect(_on_open_craft_requested)
	if not EventBus.motif_matched.is_connected(_on_motif_matched):
		var _e3: int = EventBus.motif_matched.connect(_on_motif_matched)
	if not EventBus.motif_damped.is_connected(_on_motif_damped):
		var _e4: int = EventBus.motif_damped.connect(_on_motif_damped)
	if not EventBus.guided_tool_applied.is_connected(_on_guided_tool_applied):
		var _e5: int = EventBus.guided_tool_applied.connect(_on_guided_tool_applied)
	if not EventBus.fireside_plan_linked.is_connected(_on_fireside_plan_linked):
		var _e6: int = EventBus.fireside_plan_linked.connect(_on_fireside_plan_linked)
	if not EventBus.hearth_craft_completed.is_connected(_on_hearth_craft_completed):
		var _e7: int = EventBus.hearth_craft_completed.connect(_on_hearth_craft_completed)
	if not EventBus.hearth_craft_ruined.is_connected(_on_hearth_craft_ruined):
		var _e8: int = EventBus.hearth_craft_ruined.connect(_on_hearth_craft_ruined)


func _disconnect_signals() -> void:
	if EventBus.interact_triggered.is_connected(_on_interact_triggered):
		EventBus.interact_triggered.disconnect(_on_interact_triggered)
	if parley_controller != null and parley_controller.open_craft_requested.is_connected(_on_open_craft_requested):
		parley_controller.open_craft_requested.disconnect(_on_open_craft_requested)
	if EventBus.motif_matched.is_connected(_on_motif_matched):
		EventBus.motif_matched.disconnect(_on_motif_matched)
	if EventBus.motif_damped.is_connected(_on_motif_damped):
		EventBus.motif_damped.disconnect(_on_motif_damped)
	if EventBus.guided_tool_applied.is_connected(_on_guided_tool_applied):
		EventBus.guided_tool_applied.disconnect(_on_guided_tool_applied)
	if EventBus.fireside_plan_linked.is_connected(_on_fireside_plan_linked):
		EventBus.fireside_plan_linked.disconnect(_on_fireside_plan_linked)
	if EventBus.hearth_craft_completed.is_connected(_on_hearth_craft_completed):
		EventBus.hearth_craft_completed.disconnect(_on_hearth_craft_completed)
	if EventBus.hearth_craft_ruined.is_connected(_on_hearth_craft_ruined):
		EventBus.hearth_craft_ruined.disconnect(_on_hearth_craft_ruined)


func _on_interact_triggered() -> void:
	if parley_controller.is_parley_active or hearth_station.is_seated or InputRouter.is_folio_full_open:
		return
	if player == null:
		return

	var nearest: StringName = _get_nearest_station()
	match nearest:
		&"mairi":
			parley_controller.start_parley(mairi_rig.global_position)
			_last_event_text = "Speaking with Old Mairi by the hearth."
		&"hearth":
			hearth_station.seat_at_hearth(&"recipe_rowan_ash_cord")
			_last_event_text = "Seated at the Hearthstone (Chilled/Soaked cleared)."
		&"forage":
			_grant_forage_bundle()


func _on_open_craft_requested() -> void:
	hearth_station.seat_at_hearth(&"recipe_rowan_ash_cord")
	_last_event_text = "Stepped to the Hearthstone — follow the guidebook order and watch the fire."


func _grant_forage_bundle() -> void:
	var _r: int = WorldState.add_item(&"ing_rowan_bark", 2)
	var _s: int = WorldState.add_item(&"ing_bog_salt", 2)
	EventBus.folio_notification_requested.emit("Satchel Updated", "Gathered Rowan Bark (+2) & Bog-Salt (+2)")
	_last_event_text = "Gathered Rowan Bark (+2) & Bog-Salt (+2)."


func _on_motif_matched(motif_id: StringName) -> void:
	_last_event_text = "Song echoed across the water: %s" % String(motif_id)
	EventBus.folio_notification_requested.emit("Song Answered", String(motif_id).replace("motif_loch_mor_", "").capitalize() + " Song")


func _on_motif_damped(direction_id: StringName, is_hold: bool) -> void:
	var beat: String = "Hold" if is_hold else "Tap"
	_last_event_text = "String damped (%s · %s) — ready to re-phrase immediately." % [String(direction_id), beat]


func _on_guided_tool_applied(item_id: StringName, _target_id: StringName, succeeded: bool) -> void:
	if succeeded:
		_last_event_text = "Rowan-Ash Waxed Cord struck true! Disguise broken (refundable on Threshold Recovery)."
		EventBus.folio_notification_requested.emit("Belt Tool Applied", "Rowan-Ash Waxed Cord broke the disguise")
		_tint_mock_target(Color(0.28, 0.72, 0.45, 1.0))
	else:
		_last_event_text = "Harmless recoil (%s) — %s kept safely on belt." % [
			String(tool_applicator.last_failure_reason),
			String(item_id) if item_id != &"" else "no tool equipped",
		]
		_tint_mock_target(Color(0.75, 0.44, 0.22, 1.0))


func _on_fireside_plan_linked(_clue_id: StringName, _recipe_id: StringName, _motif_id: StringName) -> void:
	_last_event_text = "Fireside Plan connected in Wayfarer's Folio!"


func _on_hearth_craft_completed(_recipe_id: StringName, _output_item_id: StringName, used_swift: bool) -> void:
	_last_event_text = "Crafted Rowan-Ash Waxed Cord (%s)!" % ("Swift Craft" if used_swift else "Mastered by hand")


func _on_hearth_craft_ruined(_recipe_id: StringName, reason: String, consumed_items: Array[StringName]) -> void:
	_last_event_text = "Batch ruined (%d common items spent, Braided Hemp preserved): %s" % [consumed_items.size(), reason]


func _grant_forage_bundle_and_refresh_hearth() -> void:
	_grant_forage_bundle()
	if hearth_station != null and hearth_station.is_seated:
		if hearth_station.is_ruined:
			hearth_station.scrub_pot()
		hearth_station._refresh_ui()


func _tint_mock_target(color: Color) -> void:
	if mock_target_mesh == null:
		return
	var mat: StandardMaterial3D = StandardMaterial3D.new()
	mat.albedo_color = color
	mat.roughness = 0.65
	mock_target_mesh.material_override = mat


func _get_nearest_station() -> StringName:
	if player == null:
		return &""
	var p: Vector3 = player.global_position
	var best_id: StringName = &""
	var best_dist: float = INTERACT_RADIUS_M

	if mairi_rig != null:
		var d_mairi: float = p.distance_to(mairi_rig.global_position)
		if d_mairi <= best_dist:
			best_dist = d_mairi
			best_id = &"mairi"
	if hearth_anchor != null:
		var d_hearth: float = p.distance_to(hearth_anchor.global_position)
		if d_hearth <= best_dist:
			best_dist = d_hearth
			best_id = &"hearth"
	if forage_basket != null:
		var d_forage: float = p.distance_to(forage_basket.global_position)
		if d_forage <= best_dist:
			best_dist = d_forage
			best_id = &"forage"
	return best_id


func _is_any_modal_overlay_open() -> bool:
	return (
		InputRouter.is_folio_full_open
		or parley_controller.is_parley_active
		or hearth_station.is_seated
		or get_tree().paused
	)


func _sync_mouse_mode() -> void:
	if DisplayServer.get_name().contains("headless") or InputRouter.replay_mode:
		return
	var desired: Input.MouseMode = Input.MOUSE_MODE_VISIBLE if _is_any_modal_overlay_open() else Input.MOUSE_MODE_CAPTURED
	if Input.mouse_mode != desired:
		Input.mouse_mode = desired


func _build_bench_prompt_ui() -> void:
	_prompt_layer = CanvasLayer.new()
	_prompt_layer.name = "BenchGuideLayer"
	_prompt_layer.layer = 15
	add_child(_prompt_layer)

	var panel: PanelContainer = PanelContainer.new()
	panel.anchor_left = 0.5
	panel.anchor_right = 0.5
	panel.anchor_top = 0.0
	panel.anchor_bottom = 0.0
	panel.offset_left = -330.0
	panel.offset_right = 330.0
	panel.offset_top = 14.0
	panel.offset_bottom = 66.0
	panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var style: StyleBoxFlat = StyleBoxFlat.new()
	style.bg_color = Color(0.08, 0.10, 0.12, 0.72)
	style.border_color = Color(0.75, 0.68, 0.56, 0.35)
	style.border_width_left = 1
	style.border_width_top = 1
	style.border_width_right = 1
	style.border_width_bottom = 1
	style.corner_radius_top_left = 4
	style.corner_radius_top_right = 4
	style.corner_radius_bottom_right = 4
	style.corner_radius_bottom_left = 4
	style.content_margin_left = 12
	style.content_margin_right = 12
	style.content_margin_top = 8
	style.content_margin_bottom = 8
	panel.add_theme_stylebox_override(&"panel", style)
	_prompt_layer.add_child(panel)

	var vbox: VBoxContainer = VBoxContainer.new()
	vbox.mouse_filter = Control.MOUSE_FILTER_IGNORE
	vbox.add_theme_constant_override(&"separation", 4)
	panel.add_child(vbox)

	_prompt_label = Label.new()
	_prompt_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_prompt_label.add_theme_font_size_override(&"font_size", 13)
	_prompt_label.add_theme_color_override(&"font_color", Color(0.96, 0.89, 0.76, 1.0))
	vbox.add_child(_prompt_label)

	_status_label = Label.new()
	_status_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_status_label.add_theme_font_size_override(&"font_size", 11)
	_status_label.add_theme_color_override(&"font_color", Color(0.78, 0.83, 0.86, 0.92))
	vbox.add_child(_status_label)


func _update_prompt_text() -> void:
	if _prompt_label == null or _status_label == null:
		return
	var nearest: StringName = _get_nearest_station()
	var action_hint: String = "Explore bench · Tab/D-Pad Up: Bookmark · J/View: Book · Hold Q/LB + Dir + Tap/Hold LMB/RT/Space: Song"
	match nearest:
		&"mairi":
			action_hint = "[E / Y] Speak with Old Mairi (Songs, Recipe & Satchel)"
		&"hearth":
			action_hint = "[E / Y] Sit at Hearthstone (Hearth-Craft & Fireside Plan)"
		&"forage":
			action_hint = "[E / Y] Gather Rowan Bark & Bog-Salt"

	var target_dist: float = 99.0
	if player != null and mock_target_mesh != null:
		target_dist = player.global_position.distance_to(mock_target_mesh.global_position)
	var range_tag: String = "IN RANGE (%.1fm <= 6.5m)" % target_dist if target_dist <= 6.5 else "%.1fm from Tarn Target" % target_dist

	_prompt_label.text = action_hint
	_status_label.text = "%s | %s | F1: Hazard Tuck | F2: Chilled | F3: Restock" % [_last_event_text, range_tag]
