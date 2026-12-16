class_name LochMorDomain
extends Node3D

## M2.1 Atmospheric Romantic Realism Loch Mór Valley Domain (ADR-002, ADR-003, ADR-007, ADR-008, ADR-011, ADR-014).
## Preserves 100% of M1.3 collider coordinates, elevations, and physics layers (Collider-Lock + Visual-Shell)
## while transplanting Terrain3D v1.1 height-blended CC0 PBR terrain, MoorAtmosphereKit (AgX + split-ambient sky +
## SSAO + VolumetricFog), FresnelStarTarn.gdshader, triplanar basalt/lichen/wetness shells, Old Mairi's Croft
## 2500K AreaLight3D hearth sanctuary, and ecological MultiMesh heather/reeds/Scots pines.

const DOMAIN_ID: StringName = &"loch_mor"
const CAIRN_ID: StringName = &"cairn_loch_mor_south"

const RIDGE_SPAWN_POS: Vector3 = Vector3(-130.0, 24.08, -90.0)
const RIDGE_LIP_WORLD_POS: Vector3 = Vector3(-121.5, 24.0, -84.0)
const CROFT_POS: Vector3 = Vector3(-12.0, 8.0, -8.0)
const WHITE_STONES_POS: Vector3 = Vector3(44.0, 3.2, 14.0)
const CAIRN_POS: Vector3 = Vector3(52.0, 2.6, 36.0)
const UPPER_SHELF_POS: Vector3 = Vector3(84.0, 1.65, 10.0)
const LOWER_RIM_POS: Vector3 = Vector3(93.5, 0.65, 10.0)
const TARN_CENTER_POS: Vector3 = Vector3(138.0, 0.0, 10.0)

const INTERACT_RADIUS_M: float = 3.4
const HEARTH_PROXIMITY_M: float = 5.5
const GLAMOUR_FADE_RATE_PER_SEC: float = 2.4


class RockSpec extends RefCounted:
	var pos: Vector3
	var ext: Vector3
	var rot_y: float
	var seed_val: int
	var use_accent: bool

	func _init(p_pos: Vector3, p_ext: Vector3, p_rot: float, p_seed: int, p_accent: bool = false) -> void:
		pos = p_pos
		ext = p_ext
		rot_y = p_rot
		seed_val = p_seed
		use_accent = p_accent

@onready var world_env: WorldEnvironment = $WorldEnvironment
@onready var sun_light: DirectionalLight3D = $SunLight
@onready var domain_cell: DomainCell = $DomainCell
@onready var terrain_tile: TerrainTile = $DomainCell/TerrainTile
@onready var surface_provider: SurfaceQueryProvider = $DomainCell/SurfaceQueryProvider
@onready var player: PlayerController = $PlayerGreybox
@onready var instrument_controller: BracedInstrumentController = $BracedInstrumentController
@onready var folio_controller: WayfarerFolioController = $WayfarerFolioController
@onready var hearth_station: HearthCraftStation = $HearthCraftStation
@onready var tool_applicator: GuidedToolApplicator = $GuidedToolApplicator
@onready var parley_controller: CrofterParleyController = $CrofterParleyController
@onready var kelpie_controller: KelpieController = $KelpieController
@onready var breadcrumb_driver: BreadcrumbAutosaveDriver = $BreadcrumbAutosaveDriver

var terrain3d: Terrain3D = null
var tarn_water_mat: ShaderMaterial = null
var biome_dressing_root: Node3D = null
var old_mairi_rig: Node3D = null
var hearth_anchor: Node3D = null
var dry_cairn_marker: Marker3D = null
var surge_water_mesh: MeshInstance3D = null
var lower_rim_mesh: MeshInstance3D = null
var star_glamour_root: Node3D = null
var sheep_herd_root: Node3D = null
var sheep_herd_controller: SheepHerdController = null
var forage_nodes: Array[ForageNode] = []
var clue_anchors: Dictionary[StringName, ClueAnchor] = {}

var _hearth_fire_light: OmniLight3D = null
var _hearth_door_area_light: AreaLight3D = null
var _croft_beacon_area_light: AreaLight3D = null
var _hearth_pot_liquid_mat: StandardMaterial3D = null
var _hearth_bellows_node: Node3D = null
var _hearth_dishes_node: Node3D = null
var _current_glamour_intensity: float = 1.0
var _target_glamour_intensity: float = 1.0
var _mist_calm_factor: float = 0.0
var _motif_calm_remaining: float = 0.0
var _resolve_ripple_active: bool = false
var _resolve_ripple_radius: float = -1.0

var _prompt_layer: CanvasLayer = null
var _prompt_label: Label = null
var _status_label: Label = null
var _idle_time_sec: float = 0.0
var _was_in_hearth_zone: bool = false
var _croft_milestone_written: bool = false
var _cairn_stamped: bool = false
var _last_event_text: String = "Follow the pale sheep trail from Arrival Ridge toward Old Mairi's warm croft window."


func _ready() -> void:
	WorldState.active_domain_id = DOMAIN_ID
	var _atmo: Dictionary = MoorAtmosphereKit.apply_to_domain(
		self,
		world_env,
		sun_light,
		TARN_CENTER_POS,
		MoorAtmosphereKit.DEFAULT_FOG_BEGIN_M,
		MoorAtmosphereKit.DEFAULT_FOG_END_M
	)
	_build_loch_mor_geometry()
	_configure_domain_and_subsystems()
	_build_prompt_hud()
	_connect_signals()

	# Start player on Arrival Ridge looking down-valley toward Old Mairi's warm croft light
	if player != null:
		player.global_position = RIDGE_SPAWN_POS
		player.velocity = Vector3.ZERO
		player.set_debug_readout_visible(false)
		RenderingServer.global_shader_parameter_set(&"player_world_pos", player.global_position)
		if player.camera_controller != null:
			var to_croft: Vector3 = CROFT_POS - RIDGE_SPAWN_POS
			player.camera_controller.yaw_rad = atan2(-to_croft.x, -to_croft.z)
			player.camera_controller.pitch_rad = deg_to_rad(-8.0)

	InputRouter.set_folio_quick_open(false)
	folio_controller.refresh_from_world_state()
	_sync_mouse_mode()


func _exit_tree() -> void:
	_disconnect_signals()


func _process(delta: float) -> void:
	var dt: float = maxf(0.0, delta)
	_idle_time_sec += dt

	# Smoothly animate FresnelStarTarn glamour_intensity (1.0 -> 0.0 on RESOLVED_GLEN) + radial resolve ripple
	if not is_equal_approx(_current_glamour_intensity, _target_glamour_intensity):
		_current_glamour_intensity = move_toward(_current_glamour_intensity, _target_glamour_intensity, dt * GLAMOUR_FADE_RATE_PER_SEC)
		if tarn_water_mat != null:
			tarn_water_mat.set_shader_parameter(&"glamour_intensity", _current_glamour_intensity)

	if _resolve_ripple_active and tarn_water_mat != null:
		_resolve_ripple_radius += dt * 40.0
		if _resolve_ripple_radius >= 98.0:
			_resolve_ripple_active = false
			_resolve_ripple_radius = -1.0
		tarn_water_mat.set_shader_parameter(&"resolve_ripple_radius", _resolve_ripple_radius)

	# Poetic drifting cloud-rift chiaroscuro + Listening Gaze / motif living mist breathing (M2_ART_BIBLE §2.4)
	if _motif_calm_remaining > 0.0:
		_motif_calm_remaining = maxf(0.0, _motif_calm_remaining - dt)
	var calm_target: float = 1.0 if (InputRouter.is_gaze_active or _motif_calm_remaining > 0.0) else 0.0
	_mist_calm_factor = move_toward(_mist_calm_factor, calm_target, dt * 1.4)
	MoorAtmosphereKit.step_poetic_atmosphere(sun_light, _idle_time_sec, _mist_calm_factor)

	# Gentle warm peat-ember hearth flicker (+/- 6%)
	var flicker: float = 1.0 + sin(_idle_time_sec * 5.2) * 0.04 + sin(_idle_time_sec * 11.7 + 0.8) * 0.025
	if _hearth_fire_light != null:
		_hearth_fire_light.light_energy = 7.2 * flicker
	if _hearth_door_area_light != null:
		_hearth_door_area_light.light_energy = 8.4 * flicker
	if _croft_beacon_area_light != null:
		_croft_beacon_area_light.light_energy = 14.0 * (0.97 + 0.03 * flicker)

	# Live 3D hearth pot honey-gold simmer glow & hand-bellows pump response (M2.2b split Hearth Kit)
	if _hearth_pot_liquid_mat != null and hearth_station != null:
		var heat_t: float = clampf((hearth_station.pot_heat - 18.0) / 82.0, 0.0, 1.0)
		var shimmer: float = 0.88 + 0.14 * sin(_idle_time_sec * 4.5)
		_hearth_pot_liquid_mat.emission_energy_multiplier = lerpf(0.95, 2.55, heat_t) * shimmer
		if hearth_station.pot_heat >= 90.0:
			_hearth_pot_liquid_mat.emission = Color(0.88, 0.24, 0.08, 1.0)
		else:
			_hearth_pot_liquid_mat.emission = Color(1.0, 0.68, 0.18, 1.0)
	if _hearth_bellows_node != null and hearth_station != null:
		var breath_squeeze: float = 1.0 - 0.06 * (0.5 + 0.5 * sin(_idle_time_sec * 2.2))
		if hearth_station.is_seated and hearth_station.pot_heat > 35.0:
			breath_squeeze -= 0.14 * absf(sin(_idle_time_sec * 6.5))
		_hearth_bellows_node.scale = Vector3(1.0, maxf(0.68, breath_squeeze), 1.0)

	if old_mairi_rig != null and not parley_controller.is_parley_active:
		parley_controller.step_living_rig(old_mairi_rig, _idle_time_sec)

	if player != null:
		var p_pos: Vector3 = player.global_position
		# Dynamic wind/footstep foliage trample uniform
		RenderingServer.global_shader_parameter_set(&"player_world_pos", p_pos)

		# Hearth proximity updates Folio firelight mood & writes Tier 2 milestone on first croft arrival
		if hearth_anchor != null and not hearth_station.is_seated:
			var in_hearth: bool = p_pos.distance_to(hearth_anchor.global_position) <= HEARTH_PROXIMITY_M
			if in_hearth != _was_in_hearth_zone:
				_was_in_hearth_zone = in_hearth
				folio_controller.set_hearth_state(in_hearth)
				if in_hearth and not _croft_milestone_written:
					_croft_milestone_written = true
					var yaw: float = player.camera_controller.get_movement_yaw() if player.camera_controller != null else 0.0
					var _saved: bool = SaveCoordinator.save_milestone("loch_mor_croft_arrival", p_pos, yaw)
					EventBus.folio_notification_requested.emit("Croft Reached", "Old Mairi's warm peat hearth")

		# Stamp Tier 4 Threshold Cairn upon entering the White-Stone / Tarn approach
		if not _cairn_stamped and p_pos.x >= WHITE_STONES_POS.x - 4.0:
			_cairn_stamped = true
			var _stamped: bool = SaveCoordinator.stamp_threshold_cairn(DOMAIN_ID, CAIRN_ID)

	_sync_mouse_mode()
	if _prompt_layer != null:
		var hide_hud: bool = (
			parley_controller.is_parley_active
			or hearth_station.is_seated
			or InputRouter.replay_mode
		)
		_prompt_layer.visible = not hide_hud
	_update_prompt_text()


func set_prompt_hud_visible(show_hud: bool) -> void:
	if _prompt_layer != null:
		_prompt_layer.visible = show_hud


func get_forage_nodes() -> Array[ForageNode]:
	return forage_nodes.duplicate()


func get_clue_anchor(clue_id: StringName) -> ClueAnchor:
	if clue_anchors.has(clue_id):
		return clue_anchors[clue_id]
	return null


func get_tarn_glamour_intensity() -> float:
	return _current_glamour_intensity


func get_tarn_glamour_target() -> float:
	return _target_glamour_intensity


func get_resolve_ripple_radius() -> float:
	return _resolve_ripple_radius


func _sample_pasture_ground_y(x: float, z: float) -> float:
	var ty: float = LochMorTerrainField.sample_height(x, z)
	if x >= 28.0 and x <= 58.0 and z >= -14.0 and z <= 28.0:
		return maxf(ty, 3.2)
	return ty


func _configure_domain_and_subsystems() -> void:
	domain_cell.domain_id = DOMAIN_ID
	domain_cell.surge_water_height = 0.0
	domain_cell.surge_dry_height = 0.0
	domain_cell.surge_flood_height = 1.15
	domain_cell.lethal_tarn_depth = 0.55
	domain_cell.surge_velocity = Vector3(-1.8, 0.0, 0.0)
	domain_cell.surge_zone_xz = Rect2(88.0, -30.0, 96.0, 82.0)
	domain_cell.floodable_ledge_top_y = 0.65

	if dry_cairn_marker != null:
		domain_cell.dry_cairn_spawn_path = domain_cell.get_path_to(dry_cairn_marker)
	if surge_water_mesh != null:
		domain_cell.surge_water_mesh_path = domain_cell.get_path_to(surge_water_mesh)
	if lower_rim_mesh != null:
		domain_cell.floodable_ledge_mesh_path = domain_cell.get_path_to(lower_rim_mesh)
	domain_cell.set_surge_water_height_immediate(0.0)

	# Register explicit hazard & woodland duff splat zones + Terrain3D fallback mapping (zones always take precedence)
	terrain_tile.default_surface_id = &"HEATHER_MOOR"
	terrain_tile.clear_zones()
	terrain_tile.register_zone(Rect2(98.0, -24.0, 1.75, 68.0), &"MIRE_MARGIN")
	terrain_tile.register_zone(Rect2(99.75, -24.0, 80.0, 68.0), &"LETHAL_BOG_TARN")
	terrain_tile.register_zone(Rect2(60.0, -32.0, 38.0, 84.0), &"WET_PEAT")
	terrain_tile.register_zone(Rect2(-82.0, 14.0, 58.0, 58.0), &"PINE_NEEDLE_DUFF")
	terrain_tile.register_zone(Rect2(-76.0, -28.0, 48.0, 42.0), &"PINE_NEEDLE_DUFF")
	terrain_tile.register_zone(Rect2(-16.0, 50.0, 108.0, 34.0), &"PINE_NEEDLE_DUFF")
	if terrain3d != null:
		terrain_tile.bind_terrain3d(terrain3d, LochMorTerrainField.get_slot_to_surface_map())

	surface_provider.domain_cell = domain_cell

	if player != null:
		tool_applicator.set_player_node(player)
		instrument_controller.set_emitter_node(player)
		breadcrumb_driver.bind_sources(player, surface_provider)
		if player.camera_controller != null:
			player.camera_controller.set_world_environment(world_env)
			parley_controller.set_camera_controller(player.camera_controller)

	if instrument_controller != null and instrument_controller.synth != null and folio_controller != null:
		folio_controller.set_harp_synth(instrument_controller.synth)

	if sheep_herd_controller != null:
		sheep_herd_controller.configure(
			player,
			Callable(self, "_sample_pasture_ground_y"),
			WorldState.is_domain_resolved(DOMAIN_ID)
		)

	parley_controller.set_crofter_rig(old_mairi_rig)
	kelpie_controller.bind_scene_nodes(
		player,
		domain_cell,
		player.camera_controller if player != null else null,
		tool_applicator,
		folio_controller,
		star_glamour_root,
		null
	)


func _connect_signals() -> void:
	if not EventBus.interact_triggered.is_connected(_on_interact_triggered):
		var _e1: int = EventBus.interact_triggered.connect(_on_interact_triggered)
	if not parley_controller.open_craft_requested.is_connected(_on_open_craft_requested):
		var _e2: int = parley_controller.open_craft_requested.connect(_on_open_craft_requested)
	if not EventBus.myth_state_changed.is_connected(_on_myth_state_changed):
		var _e3: int = EventBus.myth_state_changed.connect(_on_myth_state_changed)
	if not EventBus.myth_shockwave_telegraphed.is_connected(_on_shockwave_telegraphed):
		var _e4: int = EventBus.myth_shockwave_telegraphed.connect(_on_shockwave_telegraphed)
	if not EventBus.myth_shockwave_resolved.is_connected(_on_shockwave_resolved):
		var _e5: int = EventBus.myth_shockwave_resolved.connect(_on_shockwave_resolved)
	if not EventBus.hearth_craft_completed.is_connected(_on_hearth_craft_completed):
		var _e6: int = EventBus.hearth_craft_completed.connect(_on_hearth_craft_completed)
	if not EventBus.gaze_clue_logged.is_connected(_on_gaze_clue_logged):
		var _e7: int = EventBus.gaze_clue_logged.connect(_on_gaze_clue_logged)
	if not EventBus.guided_tool_applied.is_connected(_on_guided_tool_applied):
		var _e8: int = EventBus.guided_tool_applied.connect(_on_guided_tool_applied)
	if not EventBus.motif_matched.is_connected(_on_motif_matched):
		var _e9: int = EventBus.motif_matched.connect(_on_motif_matched)
	if sheep_herd_controller != null and not sheep_herd_controller.sheep_bleated.is_connected(_on_sheep_bleated):
		var _e10: int = sheep_herd_controller.sheep_bleated.connect(_on_sheep_bleated)


func _disconnect_signals() -> void:
	if EventBus.interact_triggered.is_connected(_on_interact_triggered):
		EventBus.interact_triggered.disconnect(_on_interact_triggered)
	if parley_controller != null and parley_controller.open_craft_requested.is_connected(_on_open_craft_requested):
		parley_controller.open_craft_requested.disconnect(_on_open_craft_requested)
	if EventBus.myth_state_changed.is_connected(_on_myth_state_changed):
		EventBus.myth_state_changed.disconnect(_on_myth_state_changed)
	if EventBus.myth_shockwave_telegraphed.is_connected(_on_shockwave_telegraphed):
		EventBus.myth_shockwave_telegraphed.disconnect(_on_shockwave_telegraphed)
	if EventBus.myth_shockwave_resolved.is_connected(_on_shockwave_resolved):
		EventBus.myth_shockwave_resolved.disconnect(_on_shockwave_resolved)
	if EventBus.hearth_craft_completed.is_connected(_on_hearth_craft_completed):
		EventBus.hearth_craft_completed.disconnect(_on_hearth_craft_completed)
	if EventBus.gaze_clue_logged.is_connected(_on_gaze_clue_logged):
		EventBus.gaze_clue_logged.disconnect(_on_gaze_clue_logged)
	if EventBus.guided_tool_applied.is_connected(_on_guided_tool_applied):
		EventBus.guided_tool_applied.disconnect(_on_guided_tool_applied)
	if EventBus.motif_matched.is_connected(_on_motif_matched):
		EventBus.motif_matched.disconnect(_on_motif_matched)
	if sheep_herd_controller != null and sheep_herd_controller.sheep_bleated.is_connected(_on_sheep_bleated):
		sheep_herd_controller.sheep_bleated.disconnect(_on_sheep_bleated)


func _on_interact_triggered() -> void:
	if player == null or parley_controller.is_parley_active or hearth_station.is_seated:
		return

	var p_pos: Vector3 = player.global_position
	# 1. Check ForageNodes first if right beside one
	for fnode: ForageNode in forage_nodes:
		if fnode != null and fnode.can_harvest() and fnode.is_player_in_range(p_pos):
			var _gathered: bool = fnode.harvest()
			_last_event_text = "Gathered %s (+%d)." % [fnode.display_name, fnode.yield_count]
			return

	# 2. Check Old Mairi or Hearthstone inside croft
	var dist_mairi: float = p_pos.distance_to(old_mairi_rig.global_position) if old_mairi_rig != null else 999.0
	var dist_hearth: float = p_pos.distance_to(hearth_anchor.global_position) if hearth_anchor != null else 999.0
	if dist_mairi <= INTERACT_RADIUS_M and dist_mairi <= dist_hearth:
		parley_controller.start_parley(old_mairi_rig.global_position)
		_last_event_text = "Speaking with Old Mairi by the peat fire."
	elif dist_hearth <= INTERACT_RADIUS_M:
		hearth_station.seat_at_hearth(&"recipe_rowan_ash_cord")
		_last_event_text = "Seated at Old Mairi's hearthstone."


func _on_open_craft_requested() -> void:
	if not hearth_station.is_seated:
		hearth_station.seat_at_hearth(&"recipe_rowan_ash_cord")


func _on_hearth_craft_completed(_recipe_id: StringName, _output_item_id: StringName, used_swift: bool) -> void:
	var p_pos: Vector3 = player.global_position if player != null else CROFT_POS
	var yaw: float = player.camera_controller.get_movement_yaw() if player != null and player.camera_controller != null else 0.0
	var _saved: bool = SaveCoordinator.save_milestone("loch_mor_cord_crafted", p_pos, yaw)
	_last_event_text = "Crafted Rowan-Ash Waxed Cord (%s)." % ("Swift Craft" if used_swift else "Mastered")


func _on_gaze_clue_logged(clue_id: StringName) -> void:
	_last_event_text = "Folio sketched: %s" % String(clue_id)


func _on_guided_tool_applied(_item_id: StringName, _target_id: StringName, succeeded: bool) -> void:
	if succeeded:
		_last_event_text = "Waxed Cord broke the Kelpie's disguise! Hold Q/LB on dry basalt and play the Unbinding Song!"
		return
	if tool_applicator == null:
		return
	var reason: StringName = tool_applicator.last_failure_reason
	match reason:
		&"out_of_range":
			var dist_m: float = player.global_position.distance_to(kelpie_controller.lull_approach_world_pos) if player != null and kelpie_controller != null else 0.0
			var max_m: float = kelpie_controller.encounter_config.guided_tool_range_m if kelpie_controller != null and kelpie_controller.encounter_config != null else 6.5
			_last_event_text = "Cord fell short (%.1fm away) — step onto the lower basalt rim (within %.1fm)!" % [dist_m, max_m]
		&"window_closed":
			if kelpie_controller != null and kelpie_controller.fsm.glamour_broken:
				_last_event_text = "Disguise is already broken — hold Q/LB on dry basalt and play the Unbinding Song!"
			elif kelpie_controller != null and kelpie_controller.fsm.current_state == MythEncounterFSM.STATE_SURGE_WAVE:
				_last_event_text = "Surge wave active — wait on the upper basalt shelf until the water recedes!"
			elif kelpie_controller != null and kelpie_controller.fsm.current_state == MythEncounterFSM.STATE_DORMANT_INVESTIGATION:
				_last_event_text = "Play the Calling Song (Q/LB) on dry basalt to summon the Kelpie first."
			else:
				_last_event_text = "Wait for the Kelpie to approach the shore before casting the Waxed Cord."
		&"wrong_tool", &"no_charges":
			_last_event_text = "Craft & carry Rowan-Ash Waxed Cord on your belt (Folio [J] -> Carry on Belt)."
		_:
			pass


func _on_motif_matched(_motif_id: StringName) -> void:
	_motif_calm_remaining = 2.6
	if kelpie_controller != null and not kelpie_controller.last_motif_feedback.is_empty():
		_last_event_text = kelpie_controller.last_motif_feedback


func _on_sheep_bleated(_sheep_index: int, _world_pos: Vector3) -> void:
	if InputRouter.replay_mode or player == null or player.audio_director == null:
		return
	player.audio_director.play_cue(&"evade_whoosh", -18.0, 1.38)


func _on_myth_state_changed(_myth_id: StringName, _prev: StringName, next_state: StringName) -> void:
	match next_state:
		MythEncounterFSM.STATE_CALLING_RITE:
			_target_glamour_intensity = 1.0
			_last_event_text = "The water stirs—something answers your Calling Song!"
		MythEncounterFSM.STATE_SURGE_WAVE:
			_target_glamour_intensity = 1.0
			_last_event_text = "Surge rising! Mantle up to the dry basalt shelf!"
		MythEncounterFSM.STATE_LULL_APPROACH:
			_target_glamour_intensity = 1.0
			_last_event_text = "Water recedes—step onto the lower rim and apply the Rowan-Ash Waxed Cord!"
		MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING:
			_target_glamour_intensity = 0.55
			_last_event_text = "Glamour broken! Brace on dry rock and play the Unbinding Song!"
		MythEncounterFSM.STATE_RESOLVED_GLEN:
			_target_glamour_intensity = 0.0
			_motif_calm_remaining = 3.2
			_resolve_ripple_active = true
			_resolve_ripple_radius = 0.0
			if tarn_water_mat != null:
				tarn_water_mat.set_shader_parameter(&"resolve_origin_xz", Vector2(97.2, 10.0))
				tarn_water_mat.set_shader_parameter(&"resolve_ripple_radius", 0.0)
			_last_event_text = "Loch Mór is unbound—the dark water reflects true sky once more."
		MythEncounterFSM.STATE_THRESHOLD_RECOVERY:
			_target_glamour_intensity = 1.0
			_resolve_ripple_active = false
			_resolve_ripple_radius = -1.0
			if tarn_water_mat != null:
				tarn_water_mat.set_shader_parameter(&"resolve_ripple_radius", -1.0)
			_last_event_text = "Pulled under—waking chilled at the dry stone cairn."
		MythEncounterFSM.STATE_DORMANT_INVESTIGATION:
			_target_glamour_intensity = 1.0
			_resolve_ripple_active = false
			_resolve_ripple_radius = -1.0
			if tarn_water_mat != null:
				tarn_water_mat.set_shader_parameter(&"resolve_ripple_radius", -1.0)
			_last_event_text = "The loch settles back into mist."


func _on_shockwave_telegraphed(_myth_id: StringName, _dur: float) -> void:
	_last_event_text = "Shockwave Backlash incoming — Evade Step or pull back behind the cairn!"


func _on_shockwave_resolved(_myth_id: StringName, evaded: bool) -> void:
	_last_event_text = "Evaded the Shockwave Backlash!" if evaded else "Caught by the Shockwave Backlash!"


func _sync_mouse_mode() -> void:
	if InputRouter.replay_mode or get_tree().paused:
		return
	var ui_open: bool = InputRouter.is_folio_full_open or parley_controller.is_parley_active or hearth_station.is_seated
	var desired: Input.MouseMode = Input.MOUSE_MODE_VISIBLE if ui_open else Input.MOUSE_MODE_CAPTURED
	if Input.mouse_mode != desired:
		Input.mouse_mode = desired


## --- Collider-Locked Terrain3D + Atmospheric Romantic Realism Landmark Dressing ---

func _build_loch_mor_geometry() -> void:
	# 1. Sculpted 512x512 m Terrain3D height-blended CC0 PBR moorland & encircling Highland cirque crags
	terrain3d = LochMorTerrainField.build_terrain3d(domain_cell)

	var geo_root: Node3D = Node3D.new()
	geo_root.name = "LochMorWhitebox"
	domain_cell.add_child(geo_root)

	# Shared Look-Dev PBR / Shader materials (calibrated dark volcanic basalt + dappled organic lichen)
	var mat_basalt_dry: ShaderMaterial = MoorAtmosphereKit.create_basalt_material(0.28, 0.54, -100.0, 0.42)
	var mat_promontory: ShaderMaterial = MoorAtmosphereKit.create_basalt_material(0.46, 0.62, -999.0, 0.44)
	var mat_lichen_shelf: ShaderMaterial = MoorAtmosphereKit.create_basalt_material(0.58, 0.66, -100.0, 0.44)
	var mat_croft_wall: ShaderMaterial = MoorAtmosphereKit.create_weathered_stone_material(0.64, 0.50, 0.58, 0.20)
	var mat_amber_glow: StandardMaterial3D = _make_mat(Color(1.0, 0.76, 0.34, 1.0), 0.18, true, Color(1.0, 0.60, 0.18, 1.0), 7.8)
	var mat_quartz: StandardMaterial3D = _make_pbr_mat(
		"res://assets/textures/pbr/dry_basalt/raw/albedo.png",
		"res://assets/textures/pbr/dry_basalt/raw/normal_gl.png",
		Color(0.84, 0.82, 0.75, 1.0),
		0.88
	)
	var mat_rowan_bark: StandardMaterial3D = _make_pbr_mat(
		"res://assets/textures/pbr/dry_basalt/raw/albedo.png",
		"res://assets/textures/pbr/dry_basalt/raw/normal_gl.png",
		Color(0.48, 0.30, 0.20, 1.0),
		0.88
	)
	mat_rowan_bark.uv1_scale = Vector3(2.0, 4.0, 2.0)
	var mat_rowan_foliage: ShaderMaterial = MoorAtmosphereKit.create_foliage_material(
		"res://assets/textures/foliage/scots_pine_bough_albedo.png",
		"res://assets/textures/foliage/scots_pine_bough_normal.png",
		Color(0.56, 0.66, 0.44),
		Color(0.92, 0.94, 0.72),
		0.12
	)
	var mat_rowan_berries: StandardMaterial3D = _make_mat(Color(0.74, 0.20, 0.14, 1.0), 0.68)
	var mat_bogsalt: StandardMaterial3D = _make_pbr_mat(
		"res://assets/textures/pbr/weathered_stone/raw/albedo.png",
		"res://assets/textures/pbr/weathered_stone/raw/normal_gl.png",
		Color(0.84, 0.91, 0.93, 1.0),
		0.42
	)
	var mat_sheep: StandardMaterial3D = _make_mat(Color(0.84, 0.82, 0.76, 1.0), 0.92)
	var mat_hidden: StandardMaterial3D = _make_mat(Color(0.32, 0.38, 0.29, 1.0), 0.92)

	# 1. ARRIVAL RIDGE (+24.0 m) + VistaVolume (trimmed cliff nose at X=-122.5, Z=-82.5 so 145m Croft amber beacon & trail shine cleanly over lip!)
	var _ridge: StaticBody3D = _add_slab(geo_root, "ArrivalRidgeDeck", Vector3(-131.5, 23.5, -91.5), Vector3(18.0, 1.0, 18.0), &"DRY_BASALT", mat_basalt_dry, 3, false)
	var mat_ridge_basalt: ShaderMaterial = MoorAtmosphereKit.create_basalt_material(0.22, 0.24, -100.0, 0.36)
	_dress_arrival_ridge_overlook(geo_root, mat_ridge_basalt)

	var vista_vol: VistaVolume = VistaVolume.new()
	vista_vol.name = "ArrivalRidgeVistaVolume"
	vista_vol.position = Vector3(-124.5, 26.2, -85.5)
	vista_vol.collision_layer = 64
	vista_vol.collision_mask = 0
	vista_vol.vista_id = &"loch_mor_arrival_ridge"
	var vista_shape: CollisionShape3D = CollisionShape3D.new()
	var vista_box: BoxShape3D = BoxShape3D.new()
	vista_box.size = Vector3(13.0, 5.5, 13.0)
	vista_shape.shape = vista_box
	vista_vol.add_child(vista_shape)
	geo_root.add_child(vista_vol)

	# 2. LOOSE SCREE DESCENT (22.5 deg slope) & MID-VALLEY -> SHEEP TRAIL UPPER (exact colliders locked; Terrain3D renders strata)
	_add_ramp_between(geo_root, "LooseScreeDescent", Vector3(-122.5, 24.0, -84.8), Vector3(-97.5, 11.0, -65.8), 12.0, &"LOOSE_SCREE", mat_hidden, 3, false)
	var _mid_ledge: StaticBody3D = _add_slab(geo_root, "MidValleyLanding", Vector3(-86.0, 10.5, -56.0), Vector3(24.0, 1.0, 22.0), &"HEATHER_MOOR", mat_hidden, 3, false)
	_add_ramp_between(geo_root, "SheepTrailUpper", Vector3(-80.0, 11.0, -51.0), Vector3(-22.0, 8.0, -14.0), 9.0, &"SHEEP_TRAIL", mat_hidden, 3, false)

	# Broad Moorland floor collider kept intact (BoxMesh hidden so Terrain3D renders seamless moorland; satisfies M1.3 integration test!)
	var _west_moor: StaticBody3D = _add_slab(geo_root, "WestMoorFloor", Vector3(-41.0, 7.40, 16.0), Vector3(82.0, 1.0, 106.0), &"HEATHER_MOOR", mat_hidden, 3, false)
	# Cushioned PINE_NEEDLE_DUFF woodland floor zones beneath the SW & western Caledonian Scots pines (0.02m proud of WestMoorFloor, clear of Croft & Rowan pads)
	var _duff_sw_approach: StaticBody3D = _add_slab(geo_root, "PineNeedleDuffSWApproach", Vector3(-52.0, 7.42, 8.5), Vector3(48.0, 1.0, 11.0), &"PINE_NEEDLE_DUFF", mat_hidden, 3, false)
	var _duff_sw_grove_west: StaticBody3D = _add_slab(geo_root, "PineNeedleDuffSWGroveWest", Vector3(-70.0, 7.42, 34.0), Vector3(16.0, 1.0, 44.0), &"PINE_NEEDLE_DUFF", mat_hidden, 3, false)
	var _duff_sw_grove_south: StaticBody3D = _add_slab(geo_root, "PineNeedleDuffSWGroveSouth", Vector3(-44.0, 7.42, 60.0), Vector3(44.0, 1.0, 14.0), &"PINE_NEEDLE_DUFF", mat_hidden, 3, false)

	# 3. OLD MAIRI'S CROFT (+8.0 m) + Pitched Mossy Roof + 2500K AreaLight3D + HearthInteriorVolume
	var _croft_pad: StaticBody3D = _add_slab(geo_root, "CroftYardPad", Vector3(-12.0, 7.5, -8.0), Vector3(24.0, 1.0, 22.0), &"DRY_BASALT", mat_hidden, 3, false)
	_build_croft_shell(geo_root, mat_croft_wall, mat_amber_glow, mat_basalt_dry)

	# 4. ROWAN MANTLE SHELVES (+11.6 m SW of Croft): Exact layer 11 colliders (box hidden) + organic sculpted pale-lichen basalt shelves
	var _rowan_base: StaticBody3D = _add_slab(geo_root, "RowanApproachPad", Vector3(-46.0, 7.5, 22.0), Vector3(30.0, 1.0, 16.0), &"DRY_BASALT", mat_hidden, 3, false)
	var _shelf1: StaticBody3D = _add_slab(geo_root, "RowanMantleShelf_1", Vector3(-46.0, 8.9, 32.0), Vector3(32.0, 1.8, 8.0), &"DRY_BASALT", mat_lichen_shelf, 11, false)
	var _shelf2: StaticBody3D = _add_slab(geo_root, "RowanMantleShelf_2", Vector3(-44.0, 10.7, 44.0), Vector3(32.0, 1.8, 16.0), &"DRY_BASALT", mat_lichen_shelf, 11, false)
	_dress_rowan_mantle_shelves(geo_root, mat_lichen_shelf, mat_basalt_dry)

	_add_forage_node(geo_root, "RowanTree_1", Vector3(-46.0, 11.6, 42.0), &"ing_rowan_bark", "Rowan Bark", 1, mat_rowan_bark, mat_rowan_foliage, mat_rowan_berries, true, 601)
	_add_forage_node(geo_root, "RowanTree_2", Vector3(-34.0, 11.6, 48.0), &"ing_rowan_bark", "Rowan Bark", 1, mat_rowan_bark, mat_rowan_foliage, mat_rowan_berries, true, 602)
	_add_forage_node(geo_root, "RowanTree_3", Vector3(-56.0, 9.8, 32.0), &"ing_rowan_bark", "Rowan Bark", 1, mat_rowan_bark, mat_rowan_foliage, mat_rowan_berries, true, 603)

	# 5. SHEEP TRAIL MID -> WHITE-STONE TERRACE (+3.2 m) (colliders locked; Terrain3D paints trail & heather)
	_add_ramp_between(geo_root, "SheepTrailMid", Vector3(-0.5, 8.0, -4.0), Vector3(29.0, 3.2, 12.0), 10.0, &"SHEEP_TRAIL", mat_hidden, 3, false)
	var _white_terrace: StaticBody3D = _add_slab(geo_root, "WhiteStoneTerrace", Vector3(44.0, 2.7, 7.0), Vector3(32.0, 1.0, 42.0), &"HEATHER_MOOR", mat_hidden, 3, false)
	var _trail_strip: StaticBody3D = _add_slab(geo_root, "WhiteStoneTrailStrip", Vector3(46.0, 3.22, 12.0), Vector3(28.0, 0.08, 6.0), &"SHEEP_TRAIL", mat_hidden, 3, false)

	# Sculpted pale weathered quartz White-Stone Perimeter Arc (+25% luminance contrast + subtle weathered spiral reliefs)
	var stone_root: Node3D = Node3D.new()
	stone_root.name = "WhiteStonePerimeterArc"
	geo_root.add_child(stone_root)
	var spiral_carve_mat: StandardMaterial3D = _make_mat(Color(0.54, 0.53, 0.48, 1.0), 0.94)
	for i: int in range(9):
		var z_pos: float = -6.0 + float(i) * 4.8
		var x_arc: float = 44.5 + sin((float(i) / 8.0) * PI) * 2.8
		var ws: MeshInstance3D = MeshInstance3D.new()
		ws.name = "WhiteStone_%d" % i
		ws.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(0.48, 0.52, 0.42), 8, 500 + i, 0.14)
		ws.material_override = mat_quartz
		ws.position = Vector3(x_arc, 3.36, z_pos)
		ws.rotation.y = float(i) * 1.12
		stone_root.add_child(ws)
		if i >= 3 and i <= 5:
			for sp_ring: int in range(2):
				var carving: MeshInstance3D = MeshInstance3D.new()
				carving.name = "SpiralCarving_%d_%d" % [i, sp_ring]
				var ring: TorusMesh = TorusMesh.new()
				ring.inner_radius = 0.045 if sp_ring == 0 else 0.105
				ring.outer_radius = 0.068 if sp_ring == 0 else 0.132
				carving.mesh = ring
				carving.material_override = spiral_carve_mat
				carving.position = Vector3(-0.36, 0.05 + float(sp_ring) * 0.01, float(sp_ring) * 0.015)
				carving.rotation_degrees = Vector3(0.0, 0.0, 90.0)
				ws.add_child(carving)

	# Living Pastoral Highland Sheep Herd (ADR-016: soft avoidance, X <= 42.8m refusal clamp, RESOLVED_GLEN shore migration)
	var _unused_sheep_mat: StandardMaterial3D = mat_sheep
	sheep_herd_controller = SheepHerdController.new()
	sheep_herd_controller.name = "SheepHerd"
	sheep_herd_controller.position = Vector3.ZERO
	geo_root.add_child(sheep_herd_controller)
	sheep_herd_root = sheep_herd_controller

	_add_clue_anchor(geo_root, &"clue_sheep_line", Vector3(43.0, 3.85, 14.0), 28.0)

	# 6. DRY-STONE RECOVERY CAIRN (+2.6 m, cairn_loch_mor_south)
	var _cairn_pad: StaticBody3D = _add_slab(geo_root, "RecoveryCairnKnoll", Vector3(52.0, 2.1, 36.0), Vector3(18.0, 1.0, 18.0), &"DRY_BASALT", mat_hidden, 3, false)
	_add_ramp_between(geo_root, "WhiteStonesToCairnRamp", Vector3(49.0, 3.2, 26.5), Vector3(51.0, 2.6, 30.5), 10.0, &"SHEEP_TRAIL", mat_hidden, 3, false)
	_add_ramp_between(geo_root, "CairnToPromontoryRamp", Vector3(58.0, 2.6, 32.0), Vector3(77.0, 1.65, 16.0), 8.0, &"DRY_BASALT", mat_hidden, 3, false)

	_build_sculpted_dry_stone_cairn(geo_root, Vector3(50.2, 2.60, 36.0), mat_croft_wall, mat_quartz)

	dry_cairn_marker = Marker3D.new()
	dry_cairn_marker.name = "DryCairnSpawn"
	dry_cairn_marker.position = Vector3(52.4, 2.68, 36.0)
	geo_root.add_child(dry_cairn_marker)

	# 7. LOWER GLEN WET PEAT APPROACH + 3 SHORELINE BOG-SALT POCKETS (+1.1 m dry basalt edges)
	_add_ramp_between(geo_root, "WhiteStonesToUpperShelf", Vector3(58.0, 3.2, 10.0), Vector3(76.5, 1.65, 10.0), 10.0, &"SHEEP_TRAIL", mat_hidden, 3, false)
	var _peat_north: StaticBody3D = _add_slab(geo_root, "ShorelinePeatNorth", Vector3(78.0, 0.50, -16.0), Vector3(36.0, 1.0, 34.0), &"WET_PEAT", mat_hidden, 3, false)
	var _peat_south: StaticBody3D = _add_slab(geo_root, "ShorelinePeatSouth", Vector3(79.0, 0.50, 38.0), Vector3(36.0, 1.0, 30.0), &"WET_PEAT", mat_hidden, 3, false)
	_add_ramp_between(geo_root, "UpperShelfToPeatNorth", Vector3(81.0, 1.65, 1.5), Vector3(76.0, 1.00, -4.0), 8.0, &"DRY_BASALT", mat_hidden, 3, false)
	_add_ramp_between(geo_root, "UpperShelfToPeatSouth", Vector3(81.0, 1.65, 18.5), Vector3(78.0, 1.00, 25.0), 8.0, &"DRY_BASALT", mat_hidden, 3, false)

	# Sculpted dry basalt stepping stones for the 3 Bog-Salt clusters
	var bs_positions: Array[Vector3] = [
		Vector3(68.0, 0.6, -22.0),
		Vector3(74.0, 0.6, 40.0),
		Vector3(92.0, 0.6, 46.0),
	]
	for b_idx: int in range(bs_positions.size()):
		var bpos: Vector3 = bs_positions[b_idx]
		var _bs_pad: StaticBody3D = _add_slab(geo_root, "BogSaltRock_%d" % (b_idx + 1), bpos, Vector3(7.0, 1.0, 7.0), &"DRY_BASALT", mat_basalt_dry, 3, false)
		var b_shell: MeshInstance3D = MeshInstance3D.new()
		b_shell.name = "BogSaltBasaltShell_%d" % (b_idx + 1)
		b_shell.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(3.6, 0.88, 3.4), 10, 710 + b_idx, 0.86)
		b_shell.material_override = mat_promontory
		b_shell.position = Vector3(bpos.x, 0.30, bpos.z)
		geo_root.add_child(b_shell)

	_add_forage_node(geo_root, "BogSaltPocket_1", Vector3(68.0, 1.1, -22.0), &"ing_bog_salt", "Bog-Salt", 1, mat_basalt_dry, mat_bogsalt, mat_bogsalt, false, 721)
	_add_forage_node(geo_root, "BogSaltPocket_2", Vector3(74.0, 1.1, 40.0), &"ing_bog_salt", "Bog-Salt", 1, mat_basalt_dry, mat_bogsalt, mat_bogsalt, false, 722)
	_add_forage_node(geo_root, "BogSaltPocket_3", Vector3(92.0, 1.1, 46.0), &"ing_bog_salt", "Bog-Salt", 1, mat_basalt_dry, mat_bogsalt, mat_bogsalt, false, 723)

	# 8. TWO-TIER STEPPED BASALT PROMONTORY (Upper Dry Shelf +1.65 m | +1.0 m Mantle Seam | Lower Rim +0.65 m)
	# Exact colliders intact (raw rectangular BoxMeshes hidden); replaced visually by tiled organic sculpted columnar basalt slabs!
	var _upper_shelf: StaticBody3D = _add_slab(geo_root, "UpperDryBasaltShelf", Vector3(83.0, 0.825, 10.0), Vector3(14.0, 1.65, 18.0), &"DRY_BASALT", mat_promontory, 11, false)
	var lower_body: StaticBody3D = _add_slab(geo_root, "LowerBasaltRim", Vector3(94.0, 0.325, 10.0), Vector3(8.0, 0.65, 14.0), &"DRY_BASALT", mat_promontory, 3, false)
	lower_rim_mesh = lower_body.get_node_or_null("Mesh") as MeshInstance3D
	_dress_basalt_promontory_shells(geo_root, mat_promontory, mat_lichen_shelf)

	# Backwards Hoofprints mud-imprint discs leading off the lower rim into the dark water + ClueAnchor 3
	var hoof_mat: StandardMaterial3D = _make_mat(Color(0.06, 0.06, 0.07, 1.0), 0.22)
	for h_idx: int in range(5):
		var hx: float = 91.2 + float(h_idx) * 1.4
		var hz: float = 9.4 + (0.35 if h_idx % 2 == 0 else -0.35)
		var hoof: MeshInstance3D = MeshInstance3D.new()
		hoof.name = "BackwardsHoofprint_%d" % h_idx
		var cyl: CylinderMesh = CylinderMesh.new()
		cyl.top_radius = 0.16
		cyl.bottom_radius = 0.19
		cyl.height = 0.03
		cyl.radial_segments = 12
		hoof.mesh = cyl
		hoof.scale = Vector3(1.15, 1.0, 0.85)
		hoof.position = Vector3(hx, 0.665, hz)
		hoof.material_override = hoof_mat
		geo_root.add_child(hoof)
	_add_clue_anchor(geo_root, &"clue_backwards_tracks", Vector3(93.5, 0.85, 10.0), 22.0)

	# 9. MANDATORY 1.75 m MIRE_MARGIN + STAR-SWALLOWED TARN (colliders intact; Terrain3D renders peat/tarn bed)
	var _mire_front: StaticBody3D = _add_slab(geo_root, "MireMarginCollar", Vector3(98.875, -0.44, 10.0), Vector3(1.75, 1.0, 62.0), &"MIRE_MARGIN", mat_hidden, 3, false)
	var _tarn_bed: StaticBody3D = _add_slab(geo_root, "StarTarnLethalBed", Vector3(138.0, -1.25, 10.0), Vector3(76.5, 1.0, 62.0), &"LETHAL_BOG_TARN", mat_hidden, 3, false)

	# Deterministic FresnelStarTarn.gdshader water plane tucked seamlessly under surrounding organic Terrain3D shorelines (ADR-002, zero SSR)
	surge_water_mesh = MeshInstance3D.new()
	surge_water_mesh.name = "DynamicSurgeWaterPlane"
	var w_plane: PlaneMesh = PlaneMesh.new()
	w_plane.size = Vector2(124.0, 102.0)
	w_plane.subdivide_width = 28
	w_plane.subdivide_depth = 28
	surge_water_mesh.mesh = w_plane
	surge_water_mesh.position = Vector3(144.0, 0.0, 10.0)
	tarn_water_mat = MoorAtmosphereKit.create_star_tarn_material(1.0)
	surge_water_mesh.material_override = tarn_water_mat
	surge_water_mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	geo_root.add_child(surge_water_mesh)

	# Keep StarGlamourPoints non-null & wired for KelpieController (placeholder spheres replaced by FresnelStarTarn.gdshader)
	star_glamour_root = Node3D.new()
	star_glamour_root.name = "StarGlamourPoints"
	geo_root.add_child(star_glamour_root)

	_add_clue_anchor(geo_root, &"clue_star_water", Vector3(114.0, 0.55, 10.0), 42.0)

	# 10. Ecological MultiMesh Biome Dressing (Heather, Mire Reeds, Seam Ferns, 2 Meshy Scots Pine Variants, Boulders)
	var pine_variant_meshes: Array[Mesh] = []
	var pine_wind: Mesh = GlbAssetKit.extract_calibrated_pine_mesh(GlbAssetKit.PATH_PINE_WINDBENT)
	if pine_wind != null:
		pine_variant_meshes.append(pine_wind)
	var pine_tall: Mesh = GlbAssetKit.extract_calibrated_pine_mesh(GlbAssetKit.PATH_PINE_TALL)
	if pine_tall != null:
		pine_variant_meshes.append(pine_tall)
	biome_dressing_root = LochMorBiomeDresser.dress_loch_mor(domain_cell, pine_variant_meshes)


func _dress_arrival_ridge_overlook(parent_node: Node3D, mat_basalt: ShaderMaterial) -> void:
	var root: Node3D = Node3D.new()
	root.name = "ArrivalRidgeRockwork"
	parent_node.add_child(root)

	# Sculpted Highland basalt overlook prow directly beneath the Wayfarer's boots at (-123.0, 24.0, -85.2),
	# keeping Z <= -84.90 flush at Y=23.99m so BOTH boots rest solidly on basalt bedrock while opening
	# a clean natural cliff drop to the southeast (Z > -84.85) straight down to the 145m Croft amber beacon!
	var deck_slabs: Array[RockSpec] = [
		# Main flat basalt prow directly under both boots (X in [-124.4, -122.1], Z in [-86.4, -84.9], top ~23.99m)
		RockSpec.new(Vector3(-123.3, 22.97, -85.75), Vector3(1.25, 1.05, 0.88), 0.04, 411),
		# Seamless northern basalt shoulder anchoring the prow back into ArrivalRidgeDeck
		RockSpec.new(Vector3(-125.2, 22.95, -87.8), Vector3(2.8, 1.06, 2.4), -0.14, 412),
		# Lower stepped basalt shelf southeast of the prow (top ~23.45m, safely below Croft sightline ray!)
		RockSpec.new(Vector3(-125.6, 22.40, -82.4), Vector3(2.8, 1.04, 2.6), 0.18, 413),
		# Broad bedrock back-apron behind the camera blending smoothly into Terrain3D heather moor
		RockSpec.new(Vector3(-129.4, 22.92, -87.4), Vector3(3.4, 1.06, 3.8), -0.09, 414),
	]
	for d_idx: int in range(deck_slabs.size()):
		var ds: RockSpec = deck_slabs[d_idx]
		var slab: MeshInstance3D = MeshInstance3D.new()
		slab.name = "RidgeOverlookDeckSlab_%d" % d_idx
		slab.mesh = OrganicMeshKit.create_sculpted_rock_mesh(ds.ext, 14, ds.seed_val, 0.96)
		slab.material_override = mat_basalt
		slab.position = ds.pos
		slab.rotation.y = ds.rot_y
		root.add_child(slab)

	# Low organic basalt outcrops flanking left & right shoulders of the overlook (leaving 145m Croft beacon & trail 100% open!)
	var lip_rocks: Array[RockSpec] = [
		RockSpec.new(Vector3(-127.8, 23.12, -78.2), Vector3(3.0, 0.80, 2.4), 0.3, 401),
		RockSpec.new(Vector3(-121.8, 23.08, -93.2), Vector3(2.8, 0.78, 2.4), 1.4, 402),
		RockSpec.new(Vector3(-136.5, 23.38, -82.5), Vector3(3.6, 0.92, 2.9), 0.8, 404),
		RockSpec.new(Vector3(-135.0, 23.35, -97.5), Vector3(4.0, 1.02, 3.2), 2.5, 405),
	]
	for idx: int in range(lip_rocks.size()):
		var spec: RockSpec = lip_rocks[idx]
		var r: MeshInstance3D = MeshInstance3D.new()
		r.name = "RidgeRockSlab_%d" % idx
		r.mesh = OrganicMeshKit.create_sculpted_rock_mesh(spec.ext, 10, spec.seed_val, 0.85)
		r.material_override = mat_basalt
		r.position = spec.pos
		r.rotation.y = spec.rot_y
		root.add_child(r)


func _dress_rowan_mantle_shelves(parent_node: Node3D, mat_lichen: ShaderMaterial, mat_basalt: ShaderMaterial) -> void:
	var root: Node3D = Node3D.new()
	root.name = "RowanShelfRockwork"
	parent_node.add_child(root)

	# Organic overlapping sculpted basalt ledge slabs forming RowanMantleShelf_1 (+9.8m) & Shelf_2 (+11.6m)
	# Strictly aligned flush with collider top (+9.8m / +11.6m) with zero sharp rectangular box edges!
	var s1_x: PackedFloat32Array = PackedFloat32Array([-59.0, -52.5, -46.0, -39.5, -33.0])
	for i: int in range(s1_x.size()):
		var r1: MeshInstance3D = MeshInstance3D.new()
		r1.name = "RowanShelf1Slab_%d" % i
		r1.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(4.6, 1.45, 4.4), 12, 640 + i, 0.90)
		r1.material_override = mat_lichen
		r1.position = Vector3(s1_x[i], 8.42, 32.0)
		root.add_child(r1)

	var s2_x: PackedFloat32Array = PackedFloat32Array([-57.0, -50.5, -44.0, -37.5, -31.0])
	for j: int in range(s2_x.size()):
		for row_z: float in [40.2, 47.6]:
			var r2: MeshInstance3D = MeshInstance3D.new()
			r2.name = "RowanShelf2Slab_%d_%d" % [j, int(row_z)]
			r2.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(4.8, 1.50, 4.8), 12, 660 + j * 3 + int(row_z), 0.90)
			r2.material_override = mat_lichen
			r2.position = Vector3(s2_x[j], 10.18, row_z)
			root.add_child(r2)

	# Grounded flank boulders anchoring both shelves into the western moor hillside
	var flanks: Array[Vector3] = [
		Vector3(-62.2, 8.6, 31.5),
		Vector3(-29.8, 8.6, 31.5),
		Vector3(-60.4, 10.2, 43.0),
		Vector3(-27.8, 10.2, 43.0),
	]
	for k: int in range(flanks.size()):
		var fb: MeshInstance3D = MeshInstance3D.new()
		fb.name = "RowanFlankBoulder_%d" % k
		fb.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(2.8, 1.5, 3.6), 9, 680 + k, 0.40)
		fb.material_override = mat_basalt
		fb.position = flanks[k]
		root.add_child(fb)


func _dress_basalt_promontory_shells(parent_node: Node3D, mat_promontory: ShaderMaterial, mat_lichen: ShaderMaterial) -> void:
	var root: Node3D = Node3D.new()
	root.name = "BasaltPromontoryRockwork"
	parent_node.add_child(root)

	# Upper Dry Basalt Shelf (+1.65 m, X 76..90, Z 1..19): interlocking sculpted volcanic basalt bedrock pavement
	# Zero rectangular concrete-box silhouette and zero jagged terrain poke-through; tops align flush with +1.65 m collider.
	var upper_specs: Array[RockSpec] = [
		RockSpec.new(Vector3(79.5, 0.44, 4.5), Vector3(5.6, 1.28, 5.2), 0.12, 801),
		RockSpec.new(Vector3(79.8, 0.44, 10.0), Vector3(5.8, 1.28, 5.4), -0.08, 802),
		RockSpec.new(Vector3(79.5, 0.44, 15.5), Vector3(5.6, 1.28, 5.2), 0.18, 803),
		RockSpec.new(Vector3(85.8, 0.44, 4.2), Vector3(5.2, 1.28, 5.0), -0.15, 804, true),
		RockSpec.new(Vector3(86.2, 0.44, 10.0), Vector3(5.4, 1.28, 5.4), 0.06, 805, true),
		RockSpec.new(Vector3(85.8, 0.44, 15.8), Vector3(5.2, 1.28, 5.0), 0.14, 806, true),
		# Interlocking basalt seam slabs bridging central joints organically
		RockSpec.new(Vector3(82.8, 0.40, 7.2), Vector3(4.8, 1.24, 4.2), 0.25, 807),
		RockSpec.new(Vector3(82.8, 0.40, 12.8), Vector3(4.8, 1.24, 4.2), -0.22, 808),
	]
	for u_idx: int in range(upper_specs.size()):
		var us: RockSpec = upper_specs[u_idx]
		var slab: MeshInstance3D = MeshInstance3D.new()
		slab.name = "UpperBasaltSlab_%d" % u_idx
		slab.mesh = OrganicMeshKit.create_sculpted_rock_mesh(us.ext, 14, us.seed_val, 0.90)
		slab.material_override = mat_lichen if us.use_accent else mat_promontory
		slab.position = us.pos
		slab.rotation.y = us.rot_y
		root.add_child(slab)

	# Lower Basalt Rim (+0.65 m, X 90..98, Z 3..17): dynamically darkens & turns slick during SURGE_WAVE!
	var lower_specs: Array[RockSpec] = [
		RockSpec.new(Vector3(93.6, -0.32, 5.4), Vector3(4.6, 1.02, 3.8), 0.14, 831),
		RockSpec.new(Vector3(94.2, -0.32, 10.0), Vector3(4.8, 1.02, 4.2), -0.09, 832),
		RockSpec.new(Vector3(93.6, -0.32, 14.6), Vector3(4.6, 1.02, 3.8), 0.16, 833),
		# Half-submerged coastal basalt shoulder steps gripping the tarn edge
		RockSpec.new(Vector3(97.2, -0.44, 7.5), Vector3(2.4, 0.88, 2.8), 0.45, 834),
		RockSpec.new(Vector3(97.2, -0.44, 12.6), Vector3(2.4, 0.88, 2.8), -0.35, 835),
	]
	for l_idx: int in range(lower_specs.size()):
		var ls: RockSpec = lower_specs[l_idx]
		var l_slab: MeshInstance3D = MeshInstance3D.new()
		l_slab.name = "LowerBasaltSlab_%d" % l_idx
		l_slab.mesh = OrganicMeshKit.create_sculpted_rock_mesh(ls.ext, 14, ls.seed_val, 0.90)
		l_slab.material_override = mat_promontory
		l_slab.position = ls.pos
		l_slab.rotation.y = ls.rot_y
		root.add_child(l_slab)


func _build_sculpted_dry_stone_cairn(parent_node: Node3D, base_pos: Vector3, mat_stone: ShaderMaterial, mat_quartz: StandardMaterial3D) -> void:
	var cairn: Node3D = Node3D.new()
	cairn.name = "DryStoneCairnMesh"
	cairn.position = base_pos
	parent_node.add_child(cairn)

	# Explicit DRY_BASALT CylinderShape3D collider (ADR-005: strictly zero Meshy trimesh colliders!)
	var cairn_body: StaticBody3D = StaticBody3D.new()
	cairn_body.name = "DryStoneCairnCollider"
	cairn_body.position = Vector3(0.0, 0.70, 0.0)
	cairn_body.collision_layer = 3
	cairn_body.collision_mask = 0
	cairn_body.set_meta(&"surface_id", &"DRY_BASALT")
	var col_shape: CollisionShape3D = CollisionShape3D.new()
	var cyl_shape: CylinderShape3D = CylinderShape3D.new()
	cyl_shape.radius = 0.56
	cyl_shape.height = 1.40
	col_shape.shape = cyl_shape
	cairn_body.add_child(col_shape)
	cairn.add_child(cairn_body)

	var cairn_glb: Node3D = GlbAssetKit.build_calibrated_cairn()
	if cairn_glb != null:
		# Face carved Pictish spiral slightly toward the approaching White-Stone path & promontory
		cairn_glb.rotation_degrees = Vector3(0.0, 155.0, 0.0)
		cairn.add_child(cairn_glb)
		return

	# Fallback procedural cairn if .glb absent
	var tiers: Array[RockSpec] = [
		RockSpec.new(Vector3(0.0, 0.24, 0.0), Vector3(0.78, 0.34, 0.72), 0.2, 901, false),
		RockSpec.new(Vector3(0.04, 0.62, -0.02), Vector3(0.60, 0.28, 0.56), 1.1, 902, false),
		RockSpec.new(Vector3(-0.03, 0.96, 0.03), Vector3(0.45, 0.24, 0.42), 2.3, 903, false),
		RockSpec.new(Vector3(0.02, 1.24, 0.0), Vector3(0.32, 0.20, 0.30), 0.7, 904, true),
	]
	for idx: int in range(tiers.size()):
		var t: RockSpec = tiers[idx]
		var s: MeshInstance3D = MeshInstance3D.new()
		s.name = "CairnStone_%d" % idx
		s.mesh = OrganicMeshKit.create_sculpted_rock_mesh(t.ext, 8, t.seed_val, 0.48)
		s.material_override = mat_quartz if t.use_accent else mat_stone
		s.position = t.pos
		s.rotation.y = t.rot_y
		cairn.add_child(s)


func _build_croft_shell(
	parent_node: Node3D,
	mat_wall: ShaderMaterial,
	mat_amber: StandardMaterial3D,
	mat_basalt: ShaderMaterial
) -> void:
	var croft: Node3D = Node3D.new()
	croft.name = "OldMairiCroft"
	croft.position = CROFT_POS
	parent_node.add_child(croft)

	# Exact preserved stone wall colliders (layer 17 = WORLD_GEOMETRY | CAMERA_OCCLUDER), skinned with weathered_stone triplanar!
	var _w_west: StaticBody3D = _add_slab(croft, "CroftWallWest", Vector3(-4.2, 2.0, 0.0), Vector3(0.45, 4.0, 7.6), &"DRY_BASALT", mat_wall, 17, true)
	var _w_north: StaticBody3D = _add_slab(croft, "CroftWallNorth", Vector3(0.0, 2.0, -3.8), Vector3(8.4, 4.0, 0.45), &"DRY_BASALT", mat_wall, 17, true)
	var _w_south: StaticBody3D = _add_slab(croft, "CroftWallSouth", Vector3(0.0, 2.0, 3.8), Vector3(8.4, 4.0, 0.45), &"DRY_BASALT", mat_wall, 17, true)
	var _w_east_n: StaticBody3D = _add_slab(croft, "CroftPillarNE", Vector3(4.2, 2.0, -2.5), Vector3(0.45, 4.0, 2.4), &"DRY_BASALT", mat_wall, 17, true)
	var _w_east_s: StaticBody3D = _add_slab(croft, "CroftPillarSE", Vector3(4.2, 2.0, 2.5), Vector3(0.45, 4.0, 2.4), &"DRY_BASALT", mat_wall, 17, true)
	var _lintel: StaticBody3D = _add_slab(croft, "CroftLintel", Vector3(4.2, 3.45, 0.0), Vector3(0.45, 1.1, 2.8), &"DRY_BASALT", mat_wall, 17, true)
	# Keep flat CroftRoof collider intact, hide its flat greybox mesh so our pitched mossy turf-thatch roof owns the silhouette
	var _roof: StaticBody3D = _add_slab(croft, "CroftRoof", Vector3(0.0, 4.15, 0.0), Vector3(9.2, 0.35, 8.4), &"DRY_BASALT", mat_wall, 17, false)

	var timber_mat: StandardMaterial3D = _make_pbr_mat(
		"res://assets/textures/pbr/wet_peat/raw/albedo.png",
		"res://assets/textures/pbr/wet_peat/raw/normal_gl.png",
		Color(0.26, 0.18, 0.13, 1.0),
		0.88
	)
	var iron_mat: StandardMaterial3D = StandardMaterial3D.new()
	iron_mat.albedo_color = Color(0.11, 0.11, 0.12)
	iron_mat.metallic = 0.65
	iron_mat.roughness = 0.56

	# Interior weathered stone flagstone floor (thin visual layer flush at y = +0.02)
	_add_visual_box(croft, "CroftStoneFloor", Vector3(0.0, -0.06, 0.0), Vector3(8.5, 0.16, 7.6), mat_wall)
	# Doorstep threshold flagstone outside East doorway
	_add_visual_box(croft, "CroftThresholdFlagstone", Vector3(5.2, -0.06, 0.0), Vector3(2.2, 0.14, 3.0), mat_wall)

	# Pitched mossy Highland turf-thatch roof + gable triangles + stone chimney stack
	var roof_mat: ShaderMaterial = MoorAtmosphereKit.create_weathered_stone_material(0.52, 0.60, 0.72, 0.10, Color(0.62, 0.66, 0.54))
	roof_mat.set_shader_parameter(&"rock_albedo_height", load("res://assets/textures/pbr/heather_moss/albedo_height.png") as Texture2D)
	roof_mat.set_shader_parameter(&"rock_normal_rough", load("res://assets/textures/pbr/heather_moss/normal_roughness.png") as Texture2D)

	for side_sign: float in [-1.0, 1.0]:
		var slope_mi: MeshInstance3D = MeshInstance3D.new()
		slope_mi.name = "CroftRoofSlope_%d" % int(side_sign)
		var rbox: BoxMesh = BoxMesh.new()
		rbox.size = Vector3(9.6, 0.38, 4.95)
		slope_mi.mesh = rbox
		slope_mi.material_override = roof_mat
		slope_mi.position = Vector3(0.0, 4.95, side_sign * 2.05)
		slope_mi.rotation_degrees = Vector3(side_sign * 25.0, 0.0, 0.0)
		croft.add_child(slope_mi)

		var eave: MeshInstance3D = MeshInstance3D.new()
		eave.name = "CroftEaveBeam_%d" % int(side_sign)
		var ebox: BoxMesh = BoxMesh.new()
		ebox.size = Vector3(9.7, 0.20, 0.18)
		eave.mesh = ebox
		eave.material_override = timber_mat
		eave.position = Vector3(0.0, 3.92, side_sign * 4.22)
		croft.add_child(eave)

	_add_visual_box(croft, "CroftRoofRidgeBeam", Vector3(0.0, 5.98, 0.0), Vector3(9.8, 0.28, 0.28), timber_mat)
	# Stone gable upper caps closing the pitched roof triangles on West & East ends
	_add_visual_box(croft, "CroftGableWest", Vector3(-4.15, 4.72, 0.0), Vector3(0.52, 1.55, 5.4), mat_wall)
	_add_visual_box(croft, "CroftGableEast", Vector3(4.15, 4.72, 0.0), Vector3(0.52, 1.55, 5.4), mat_wall)
	# Weathered stone chimney stack + chimney coping cap above the western peat hearth
	_add_visual_box(croft, "CroftChimneyStack", Vector3(-3.85, 5.75, -0.4), Vector3(1.38, 2.55, 1.48), mat_wall)
	_add_visual_box(croft, "CroftChimneyCap", Vector3(-3.85, 7.08, -0.4), Vector3(1.58, 0.20, 1.68), mat_basalt)

	# Modular CC0 PBR stone corner quoins & interior exposed timber roof rafters (exact M1.3 wall collider parity!)
	for qx: float in [-4.32, 4.32]:
		for qz: float in [-3.92, 3.92]:
			for qy: int in range(4):
				_add_visual_box(
					croft,
					"CroftQuoin_%d_%d_%d" % [int(signf(qx)), int(signf(qz)), qy],
					Vector3(qx, 0.52 + float(qy) * 0.96, qz),
					Vector3(0.56 if qy % 2 == 0 else 0.44, 0.42, 0.44 if qy % 2 == 0 else 0.56),
					mat_basalt
				)
	for rx: float in [-2.4, 0.0, 2.4]:
		_add_visual_box(croft, "CroftInteriorTieBeam_%d" % int(rx * 10.0), Vector3(rx, 3.82, 0.0), Vector3(0.20, 0.22, 7.4), timber_mat)

	# Heavy timber doorway frame + half-open plank door (swung cleanly inward along north jamb, clear of player walk path!)
	_add_visual_box(croft, "TimberDoorLintel", Vector3(4.22, 2.92, 0.0), Vector3(0.62, 0.22, 2.75), timber_mat)
	_add_visual_box(croft, "TimberDoorJambN", Vector3(4.22, 1.45, -1.26), Vector3(0.56, 2.90, 0.18), timber_mat)
	_add_visual_box(croft, "TimberDoorJambS", Vector3(4.22, 1.45, 1.26), Vector3(0.56, 2.90, 0.18), timber_mat)

	# Thin-place threshold talisman: small red-thread rowan charm above Old Mairi's stone doorway lintel (M2_ART_BIBLE §2.4)
	var lintel_charm: Node3D = Node3D.new()
	lintel_charm.name = "RowanLintelCharm"
	lintel_charm.position = Vector3(4.56, 2.86, 0.0)
	croft.add_child(lintel_charm)
	var thread_mat: StandardMaterial3D = _make_mat(Color(0.66, 0.14, 0.11, 1.0), 0.78)
	var twig_mesh: CylinderMesh = CylinderMesh.new()
	twig_mesh.top_radius = 0.018
	twig_mesh.bottom_radius = 0.022
	twig_mesh.height = 0.46
	var twig_a: MeshInstance3D = MeshInstance3D.new()
	twig_a.name = "RowanTwigA"
	twig_a.mesh = twig_mesh
	twig_a.material_override = timber_mat
	twig_a.rotation_degrees = Vector3(72.0, 0.0, 10.0)
	lintel_charm.add_child(twig_a)
	var twig_b: MeshInstance3D = MeshInstance3D.new()
	twig_b.name = "RowanTwigB"
	twig_b.mesh = twig_mesh
	twig_b.material_override = timber_mat
	twig_b.rotation_degrees = Vector3(-72.0, 0.0, -8.0)
	lintel_charm.add_child(twig_b)
	var thread_wrap: MeshInstance3D = MeshInstance3D.new()
	thread_wrap.name = "RedThreadKnot"
	var knot_torus: TorusMesh = TorusMesh.new()
	knot_torus.inner_radius = 0.022
	knot_torus.outer_radius = 0.046
	thread_wrap.mesh = knot_torus
	thread_wrap.material_override = thread_mat
	thread_wrap.rotation_degrees = Vector3(0.0, 0.0, 90.0)
	lintel_charm.add_child(thread_wrap)
	for b_i: int in range(3):
		var charm_berry: MeshInstance3D = MeshInstance3D.new()
		charm_berry.name = "CharmBerry_%d" % b_i
		var bsph: SphereMesh = SphereMesh.new()
		bsph.radius = 0.024
		bsph.height = 0.048
		charm_berry.mesh = bsph
		charm_berry.material_override = thread_mat
		charm_berry.position = Vector3(0.03, -0.04 - float(b_i) * 0.02, float(b_i - 1) * 0.035)
		lintel_charm.add_child(charm_berry)

	var open_door: MeshInstance3D = MeshInstance3D.new()
	open_door.name = "OpenTimberDoor"
	var dbox: BoxMesh = BoxMesh.new()
	dbox.size = Vector3(0.12, 2.76, 1.38)
	open_door.mesh = dbox
	open_door.material_override = timber_mat
	open_door.position = Vector3(3.52, 1.38, -1.48)
	open_door.rotation_degrees = Vector3(0.0, -58.0, 0.0)
	croft.add_child(open_door)

	# Glowing Warm Amber Leaded Windows facing NW, SW & N toward Arrival Ridge (-130, +24, -90) — visible across 145 m mist!
	_add_visual_box(croft, "AmberWindowBeaconNW", Vector3(-4.46, 2.35, -1.6), Vector3(0.16, 1.5, 2.1), mat_amber)
	_add_visual_box(croft, "WindowFrameNWSill", Vector3(-4.52, 1.56, -1.6), Vector3(0.28, 0.16, 2.34), timber_mat)
	_add_visual_box(croft, "WindowFrameNWTop", Vector3(-4.52, 3.14, -1.6), Vector3(0.28, 0.16, 2.34), timber_mat)
	_add_visual_box(croft, "WindowMullionNWV", Vector3(-4.54, 2.35, -1.6), Vector3(0.08, 1.52, 0.10), timber_mat)
	_add_visual_box(croft, "WindowMullionNWH", Vector3(-4.54, 2.35, -1.6), Vector3(0.08, 0.10, 2.12), timber_mat)

	# Second West-wall amber cottage window right-offset cleanly clear of the Wayfarer silhouette from Arrival Ridge
	_add_visual_box(croft, "AmberWindowBeaconSW", Vector3(-4.46, 2.35, 1.65), Vector3(0.16, 1.45, 1.9), mat_amber)
	_add_visual_box(croft, "WindowFrameSWSill", Vector3(-4.52, 1.58, 1.65), Vector3(0.28, 0.16, 2.14), timber_mat)
	_add_visual_box(croft, "WindowFrameSWTop", Vector3(-4.52, 3.12, 1.65), Vector3(0.28, 0.16, 2.14), timber_mat)
	_add_visual_box(croft, "WindowMullionSWV", Vector3(-4.54, 2.35, 1.65), Vector3(0.08, 1.46, 0.10), timber_mat)
	_add_visual_box(croft, "WindowMullionSWH", Vector3(-4.54, 2.35, 1.65), Vector3(0.08, 0.10, 1.92), timber_mat)

	_add_visual_box(croft, "AmberWindowBeaconN", Vector3(-1.4, 2.35, -4.06), Vector3(2.1, 1.5, 0.16), mat_amber)
	_add_visual_box(croft, "WindowFrameNSill", Vector3(-1.4, 1.56, -4.12), Vector3(2.34, 0.16, 0.28), timber_mat)
	_add_visual_box(croft, "WindowFrameNTop", Vector3(-1.4, 3.14, -4.12), Vector3(2.34, 0.16, 0.28), timber_mat)
	_add_visual_box(croft, "WindowMullionNV", Vector3(-1.4, 2.35, -4.14), Vector3(0.10, 1.52, 0.08), timber_mat)
	_add_visual_box(croft, "WindowMullionNH", Vector3(-1.4, 2.35, -4.14), Vector3(2.12, 0.10, 0.08), timber_mat)

	# Grounded stone foundation anchor boulders around croft perimeter (eliminates sharp box-to-ground seam)
	var anchor_pts: Array[Vector3] = [
		Vector3(-4.55, 0.14, -3.55), Vector3(-4.55, 0.12, 0.45), Vector3(-4.55, 0.15, 3.65),
		Vector3(-1.55, 0.10, -4.12), Vector3(2.15, 0.12, -4.12), Vector3(4.52, 0.14, -3.65),
		Vector3(-1.85, 0.12, 4.12), Vector3(1.85, 0.10, 4.12), Vector3(4.52, 0.14, 3.55),
	]
	for a_idx: int in range(anchor_pts.size()):
		var ab: MeshInstance3D = MeshInstance3D.new()
		ab.name = "CroftFoundationBoulder_%d" % a_idx
		ab.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(0.75, 0.42, 0.68), 8, 920 + a_idx, 0.20)
		ab.material_override = mat_basalt
		ab.position = anchor_pts[a_idx]
		ab.rotation.y = float(a_idx) * 1.15
		croft.add_child(ab)

	# Godot 4.7 AreaLight3D warm 2500K beacons slicing through VolumetricFog (zero OmniLight3D shadow passes!)
	_croft_beacon_area_light = AreaLight3D.new()
	_croft_beacon_area_light.name = "CroftWindowBeaconAreaLightNW"
	_croft_beacon_area_light.position = Vector3(-5.15, 2.45, -3.15)
	_croft_beacon_area_light.rotation_degrees = Vector3(-6.0, 52.0, 0.0)
	_croft_beacon_area_light.area_size = Vector2(2.8, 1.8)
	_croft_beacon_area_light.area_range = 42.0
	_croft_beacon_area_light.light_color = Color(1.0, 0.62, 0.22, 1.0)
	_croft_beacon_area_light.light_energy = 14.0
	_croft_beacon_area_light.light_volumetric_fog_energy = 8.5
	_croft_beacon_area_light.shadow_enabled = false
	croft.add_child(_croft_beacon_area_light)

	_hearth_door_area_light = AreaLight3D.new()
	_hearth_door_area_light.name = "HearthDoorAreaLight"
	_hearth_door_area_light.position = Vector3(4.55, 1.55, 0.0)
	_hearth_door_area_light.rotation_degrees = Vector3(-12.0, -90.0, 0.0)
	_hearth_door_area_light.area_size = Vector2(2.1, 2.3)
	_hearth_door_area_light.area_range = 24.0
	_hearth_door_area_light.light_color = Color(1.0, 0.60, 0.24, 1.0)
	_hearth_door_area_light.light_energy = 8.4
	_hearth_door_area_light.light_volumetric_fog_energy = 6.2
	_hearth_door_area_light.shadow_enabled = true
	croft.add_child(_hearth_door_area_light)

	# Interior Hearthstone + dry-stone fireplace arch + hanging iron pot + glowing peat embers
	hearth_anchor = Node3D.new()
	hearth_anchor.name = "HearthStoneAnchor"
	hearth_anchor.position = Vector3(-2.6, 0.0, -0.4)
	croft.add_child(hearth_anchor)

	_add_visual_box(hearth_anchor, "HearthBase", Vector3(-0.35, 0.16, 0.0), Vector3(1.65, 0.32, 2.15), mat_wall)
	_add_visual_box(hearth_anchor, "HearthCheekN", Vector3(-0.55, 1.05, -0.95), Vector3(1.25, 1.90, 0.52), mat_wall)
	_add_visual_box(hearth_anchor, "HearthCheekS", Vector3(-0.55, 1.05, 0.95), Vector3(1.25, 1.90, 0.52), mat_wall)
	_add_visual_box(hearth_anchor, "HearthMantel", Vector3(-0.50, 2.08, 0.0), Vector3(1.38, 0.36, 2.55), mat_wall)

	var ember_mat: StandardMaterial3D = _make_mat(Color(0.24, 0.06, 0.02, 1.0), 0.92, true, Color(1.0, 0.42, 0.08, 1.0), 4.6)
	var embers: MeshInstance3D = MeshInstance3D.new()
	embers.name = "HearthEmbers"
	embers.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(0.48, 0.22, 0.58), 8, 777, 0.25)
	embers.position = Vector3(-0.32, 0.38, 0.0)
	embers.material_override = ember_mat
	hearth_anchor.add_child(embers)

	# Split Interactive Hearth Props (M2.2b Meshy kit: open-rim cauldron + honey-gold simmer, live bellows, ingredient tray)
	var pot_glb: Node3D = GlbAssetKit.build_calibrated_hearth_pot(true)
	if pot_glb != null:
		pot_glb.name = "HearthIronPot"
		pot_glb.position = Vector3(-0.28, 0.44, 0.0)
		hearth_anchor.add_child(pot_glb)
		var liq_node: Node = pot_glb.get_node_or_null("SimmerLiquidSurface")
		if liq_node is MeshInstance3D:
			var liq_mi: MeshInstance3D = liq_node as MeshInstance3D
			if liq_mi.material_override is StandardMaterial3D:
				_hearth_pot_liquid_mat = liq_mi.material_override as StandardMaterial3D
	else:
		var pot: MeshInstance3D = MeshInstance3D.new()
		pot.name = "HearthIronPot"
		var pot_sph: SphereMesh = SphereMesh.new()
		pot_sph.radius = 0.28
		pot_sph.height = 0.46
		pot.mesh = pot_sph
		pot.material_override = iron_mat
		pot.position = Vector3(-0.28, 0.84, 0.0)
		hearth_anchor.add_child(pot)

	var bellows_glb: Node3D = GlbAssetKit.build_calibrated_hearth_bellows()
	if bellows_glb != null:
		bellows_glb.name = "HearthHandBellows"
		bellows_glb.position = Vector3(0.32, 0.32, 0.62)
		bellows_glb.rotation_degrees = Vector3(0.0, 128.0, 0.0)
		hearth_anchor.add_child(bellows_glb)
		_hearth_bellows_node = bellows_glb

	# Rustic hearthside timber prep table holding tallow/bark/salt/hemp ingredient tray
	_add_visual_box(hearth_anchor, "HearthPrepTable", Vector3(0.18, 0.38, -1.58), Vector3(0.84, 0.76, 0.72), timber_mat)
	var dishes_glb: Node3D = GlbAssetKit.build_calibrated_hearth_dishes()
	if dishes_glb != null:
		dishes_glb.name = "HearthIngredientDishes"
		dishes_glb.position = Vector3(0.18, 0.76, -1.58)
		dishes_glb.rotation_degrees = Vector3(0.0, 18.0, 0.0)
		hearth_anchor.add_child(dishes_glb)
		_hearth_dishes_node = dishes_glb

	# Shadow-free warm interior firelight centered by the hearth embers (zero 6-face cubemap shadow overhead)
	_hearth_fire_light = OmniLight3D.new()
	_hearth_fire_light.name = "CroftHearthInteriorLight"
	_hearth_fire_light.position = Vector3(-1.95, 1.35, -0.35)
	_hearth_fire_light.light_color = Color(1.0, 0.54, 0.18, 1.0)
	_hearth_fire_light.light_energy = 7.2
	_hearth_fire_light.light_volumetric_fog_energy = 3.8
	_hearth_fire_light.omni_range = 15.0
	_hearth_fire_light.shadow_enabled = false
	croft.add_child(_hearth_fire_light)

	# HearthInteriorVolume extended past doorway threshold (LESSONS.md, exact preserved collider!)
	var hiv: HearthInteriorVolume = HearthInteriorVolume.new()
	hiv.name = "CroftHearthInteriorVolume"
	hiv.position = Vector3(0.6, 1.8, 0.0)
	hiv.collision_layer = 64
	hiv.collision_mask = 0
	hiv.interior_id = &"loch_mor_croft_interior"
	var hiv_shape: CollisionShape3D = CollisionShape3D.new()
	var hiv_box: BoxShape3D = BoxShape3D.new()
	hiv_box.size = Vector3(10.0, 3.6, 7.6)
	hiv_shape.shape = hiv_box
	hiv.add_child(hiv_shape)
	croft.add_child(hiv)

	# Living Painterly Old Mairi Rig (old_mairi_crofter.glb mounted cleanly while preserving Torso/Head/StirArm contract!)
	old_mairi_rig = Node3D.new()
	old_mairi_rig.name = "OldMairiRig"
	old_mairi_rig.position = Vector3(-0.6, 0.0, 1.5)
	old_mairi_rig.rotation_degrees = Vector3(0.0, -35.0, 0.0)
	croft.add_child(old_mairi_rig)

	var mairi_glb: Node3D = GlbAssetKit.build_calibrated_old_mairi()
	if mairi_glb != null:
		var torso_pivot_node: Node3D = Node3D.new()
		torso_pivot_node.name = "Torso"
		torso_pivot_node.position = Vector3(0.0, 0.72, 0.0)
		old_mairi_rig.add_child(torso_pivot_node)

		mairi_glb.position = Vector3(0.0, -0.72, 0.0)
		torso_pivot_node.add_child(mairi_glb)

		var head_socket: Node3D = Node3D.new()
		head_socket.name = "Head"
		head_socket.position = Vector3(0.0, 1.40, 0.0)
		old_mairi_rig.add_child(head_socket)

		var stir_arm_socket: Node3D = Node3D.new()
		stir_arm_socket.name = "StirArm"
		stir_arm_socket.position = Vector3(-0.12, 0.86, -0.26)
		old_mairi_rig.add_child(stir_arm_socket)
	else:
		var shawl_mat: StandardMaterial3D = _make_mat(Color(0.36, 0.24, 0.17, 1.0), 0.90)
		var torso: MeshInstance3D = MeshInstance3D.new()
		torso.name = "Torso"
		var t_cap: CapsuleMesh = CapsuleMesh.new()
		t_cap.radius = 0.28
		t_cap.height = 1.15
		torso.mesh = t_cap
		torso.position = Vector3(0.0, 0.72, 0.0)
		torso.material_override = shawl_mat
		old_mairi_rig.add_child(torso)

		var head: MeshInstance3D = MeshInstance3D.new()
		head.name = "Head"
		var h_sph: SphereMesh = SphereMesh.new()
		h_sph.radius = 0.20
		h_sph.height = 0.40
		head.mesh = h_sph
		head.position = Vector3(0.0, 1.48, 0.0)
		head.material_override = shawl_mat
		old_mairi_rig.add_child(head)

		var stir_arm: MeshInstance3D = MeshInstance3D.new()
		stir_arm.name = "StirArm"
		var a_box: BoxMesh = BoxMesh.new()
		a_box.size = Vector3(0.14, 0.14, 0.46)
		stir_arm.mesh = a_box
		stir_arm.position = Vector3(-0.26, 0.92, -0.22)
		stir_arm.material_override = shawl_mat
		old_mairi_rig.add_child(stir_arm)


func _add_forage_node(
	parent_node: Node3D,
	node_name: String,
	pos: Vector3,
	ingredient_id: StringName,
	display_name: String,
	yield_count: int,
	base_mat: Material,
	foliage_mat: Material,
	accent_mat: Material,
	is_tree: bool,
	seed_val: int
) -> void:
	var fnode: ForageNode = ForageNode.new()
	fnode.name = node_name
	fnode.position = pos
	fnode.ingredient_id = ingredient_id
	fnode.display_name = display_name
	fnode.yield_count = yield_count
	parent_node.add_child(fnode)

	if is_tree:
		# Anti-cloning: 120-deg offset yaw bands + distinct scale tiers per Rowan tree (ADR-016)
		var tree_idx: int = seed_val % 3
		fnode.rotation.y = float(tree_idx) * (TAU / 3.0) + 0.28
		var scale_tier: float = [0.92, 1.06, 1.14][tree_idx]
		fnode.scale = Vector3(scale_tier, lerpf(1.0, scale_tier, 0.85), scale_tier)

		# Explicit trunk-only CylinderShape3D collider (WORLD_GEOMETRY, zero Meshy trimesh!)
		var rowan_col_body: StaticBody3D = StaticBody3D.new()
		rowan_col_body.name = "RowanTrunkCollider"
		rowan_col_body.position = Vector3(0.0, 1.15, 0.0)
		rowan_col_body.collision_layer = 1
		rowan_col_body.collision_mask = 0
		var rowan_cs: CollisionShape3D = CollisionShape3D.new()
		var rowan_cyl: CylinderShape3D = CylinderShape3D.new()
		rowan_cyl.radius = 0.22
		rowan_cyl.height = 2.3
		rowan_cs.shape = rowan_cyl
		rowan_col_body.add_child(rowan_cs)
		fnode.add_child(rowan_col_body)

		var harvest_vis: Node3D = Node3D.new()
		harvest_vis.name = "HarvestVisual"
		fnode.add_child(harvest_vis)

		var rowan_glb: Node3D = GlbAssetKit.build_calibrated_rowan(true)
		if rowan_glb != null:
			fnode.add_child(rowan_glb)
			# Harvestable lower crimson berry & bark-strip clusters tucked into HarvestVisual so harvesting hides them cleanly
			var berry_offsets: Array[Vector3] = [
				Vector3(0.55, 2.10, 0.25),
				Vector3(-0.22, 2.35, -0.18),
				Vector3(0.85, 1.95, 0.05),
				Vector3(0.18, 1.35, 0.24),
			]
			for b_idx: int in range(berry_offsets.size()):
				var berry: MeshInstance3D = MeshInstance3D.new()
				berry.name = "RowanBerries_%d" % b_idx
				berry.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(0.16, 0.12, 0.15), 6, seed_val + 40 + b_idx, 0.0)
				berry.material_override = accent_mat
				berry.position = berry_offsets[b_idx]
				harvest_vis.add_child(berry)
		else:
			# Fallback procedural rowan if .glb absent
			var trunk: MeshInstance3D = MeshInstance3D.new()
			trunk.name = "Trunk"
			trunk.mesh = OrganicMeshKit.create_gnarled_trunk_mesh(3.4, 0.22, 0.06, Vector2(0.85, 0.52), 0.72, seed_val)
			trunk.material_override = base_mat
			fnode.add_child(trunk)

			var bough_mesh: ArrayMesh = OrganicMeshKit.create_pine_canopy_cluster_mesh(1.85)
			var crown_offsets: Array[Vector3] = [
				Vector3(0.62, 3.25, 0.38),
				Vector3(1.18, 2.72, 0.68),
				Vector3(0.08, 2.85, -0.32),
			]
			for c_idx: int in range(crown_offsets.size()):
				var canopy: MeshInstance3D = MeshInstance3D.new()
				canopy.name = "RowanCrown_%d" % c_idx
				canopy.mesh = bough_mesh
				canopy.material_override = foliage_mat
				canopy.position = crown_offsets[c_idx]
				canopy.rotation.y = float(seed_val + c_idx) * 1.4
				canopy.scale = Vector3.ONE * (0.95 if c_idx == 0 else 0.78)
				harvest_vis.add_child(canopy)
	else:
		# Sculpted crystalline Bog-Salt mineral outcrops ("HarvestVisual")
		var harvest_vis: Node3D = Node3D.new()
		harvest_vis.name = "HarvestVisual"
		fnode.add_child(harvest_vis)

		var salt_parts: Array[RockSpec] = [
			RockSpec.new(Vector3(0.0, 0.14, 0.0), Vector3(0.46, 0.24, 0.38), 0.3, seed_val),
			RockSpec.new(Vector3(0.34, 0.11, 0.22), Vector3(0.32, 0.18, 0.28), 1.4, seed_val + 1),
			RockSpec.new(Vector3(-0.30, 0.10, -0.18), Vector3(0.34, 0.16, 0.26), 2.5, seed_val + 2),
			RockSpec.new(Vector3(-0.14, 0.16, 0.28), Vector3(0.26, 0.22, 0.24), 0.9, seed_val + 3),
		]
		for s_idx: int in range(salt_parts.size()):
			var sp: RockSpec = salt_parts[s_idx]
			var crystal: MeshInstance3D = MeshInstance3D.new()
			crystal.name = "BogSaltCrystal_%d" % s_idx
			crystal.mesh = OrganicMeshKit.create_sculpted_rock_mesh(sp.ext, 7, sp.seed_val, 0.15)
			crystal.material_override = accent_mat
			crystal.position = sp.pos
			crystal.rotation.y = sp.rot_y
			harvest_vis.add_child(crystal)

	forage_nodes.append(fnode)


func _add_clue_anchor(parent_node: Node3D, clue_id: StringName, pos: Vector3, max_range: float) -> void:
	var anchor: ClueAnchor = ClueAnchor.new()
	anchor.name = "ClueAnchor_%s" % String(clue_id)
	anchor.clue_id = clue_id
	anchor.max_gaze_distance_m = max_range
	anchor.position = pos
	parent_node.add_child(anchor)
	clue_anchors[clue_id] = anchor


func _add_slab(
	parent_node: Node3D,
	node_name: String,
	center_pos: Vector3,
	slab_size: Vector3,
	surface_id: StringName,
	mat: Material,
	layer_mask: int,
	mesh_visible: bool = true
) -> StaticBody3D:
	var body: StaticBody3D = StaticBody3D.new()
	body.name = node_name
	body.position = center_pos
	body.collision_layer = layer_mask
	body.collision_mask = 0
	body.set_meta(&"surface_id", surface_id)
	parent_node.add_child(body)

	var col: CollisionShape3D = CollisionShape3D.new()
	var box_shape: BoxShape3D = BoxShape3D.new()
	box_shape.size = slab_size
	col.shape = box_shape
	body.add_child(col)

	var mesh_inst: MeshInstance3D = MeshInstance3D.new()
	mesh_inst.name = "Mesh"
	var box_mesh: BoxMesh = BoxMesh.new()
	box_mesh.size = slab_size
	mesh_inst.mesh = box_mesh
	mesh_inst.material_override = mat
	mesh_inst.visible = mesh_visible
	body.add_child(mesh_inst)

	return body


func _add_ramp_between(
	parent_node: Node3D,
	node_name: String,
	top_pt: Vector3,
	bot_pt: Vector3,
	width_m: float,
	surface_id: StringName,
	mat: Material,
	layer_mask: int,
	mesh_visible: bool = true
) -> void:
	var delta_v: Vector3 = bot_pt - top_pt
	var horiz_len: float = Vector2(delta_v.x, delta_v.z).length()
	var full_len: float = delta_v.length() + 1.4
	var slope_rad: float = atan2(top_pt.y - bot_pt.y, maxf(0.1, horiz_len))
	var yaw: float = atan2(delta_v.x, delta_v.z)
	var thickness: float = 0.8

	var body: StaticBody3D = StaticBody3D.new()
	body.name = node_name
	body.basis = Basis(Vector3.UP, yaw) * Basis(Vector3.RIGHT, slope_rad)
	body.position = (top_pt + bot_pt) * 0.5 - body.basis.y * (thickness * 0.5)
	body.collision_layer = layer_mask
	body.collision_mask = 0
	body.set_meta(&"surface_id", surface_id)
	parent_node.add_child(body)

	var col: CollisionShape3D = CollisionShape3D.new()
	var box_shape: BoxShape3D = BoxShape3D.new()
	box_shape.size = Vector3(width_m, thickness, full_len)
	col.shape = box_shape
	body.add_child(col)

	var mesh_inst: MeshInstance3D = MeshInstance3D.new()
	mesh_inst.name = "Mesh"
	var box_mesh: BoxMesh = BoxMesh.new()
	box_mesh.size = Vector3(width_m, thickness, full_len)
	mesh_inst.mesh = box_mesh
	mesh_inst.material_override = mat
	mesh_inst.visible = mesh_visible
	body.add_child(mesh_inst)


func _add_visual_box(
	parent_node: Node3D,
	node_name: String,
	pos: Vector3,
	box_size: Vector3,
	mat: Material
) -> void:
	var mesh_inst: MeshInstance3D = MeshInstance3D.new()
	mesh_inst.name = node_name
	mesh_inst.position = pos
	var bm: BoxMesh = BoxMesh.new()
	bm.size = box_size
	mesh_inst.mesh = bm
	mesh_inst.material_override = mat
	parent_node.add_child(mesh_inst)


func _make_mat(
	albedo: Color,
	roughness_val: float,
	emissive: bool = false,
	emission_col: Color = Color.BLACK,
	emission_energy: float = 1.0
) -> StandardMaterial3D:
	var mat: StandardMaterial3D = StandardMaterial3D.new()
	mat.albedo_color = albedo
	mat.roughness = roughness_val
	if emissive:
		mat.emission_enabled = true
		mat.emission = emission_col
		mat.emission_energy_multiplier = emission_energy
	return mat


func _make_pbr_mat(albedo_path: String, normal_path: String, tint: Color, roughness_val: float) -> StandardMaterial3D:
	var mat: StandardMaterial3D = StandardMaterial3D.new()
	mat.albedo_texture = load(albedo_path) as Texture2D
	mat.normal_enabled = true
	mat.normal_texture = load(normal_path) as Texture2D
	mat.albedo_color = tint
	mat.roughness = roughness_val
	return mat


func _build_prompt_hud() -> void:
	_prompt_layer = CanvasLayer.new()
	_prompt_layer.name = "LochMorPromptHUD"
	_prompt_layer.layer = 12
	add_child(_prompt_layer)

	var bar_panel: PanelContainer = PanelContainer.new()
	bar_panel.anchor_left = 0.5
	bar_panel.anchor_right = 0.5
	bar_panel.anchor_top = 0.0
	bar_panel.anchor_bottom = 0.0
	bar_panel.offset_left = -350.0
	bar_panel.offset_right = 350.0
	bar_panel.offset_top = 12.0
	bar_panel.offset_bottom = 66.0
	bar_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var style: StyleBoxFlat = StyleBoxFlat.new()
	style.bg_color = Color(0.08, 0.10, 0.12, 0.74)
	style.border_color = Color(0.76, 0.72, 0.62, 0.34)
	style.border_width_left = 1
	style.border_width_top = 1
	style.border_width_right = 1
	style.border_width_bottom = 1
	style.corner_radius_top_left = 6
	style.corner_radius_top_right = 6
	style.corner_radius_bottom_right = 6
	style.corner_radius_bottom_left = 6
	style.content_margin_left = 14
	style.content_margin_right = 14
	style.content_margin_top = 6
	style.content_margin_bottom = 6
	bar_panel.add_theme_stylebox_override(&"panel", style)
	_prompt_layer.add_child(bar_panel)

	var vbox: VBoxContainer = VBoxContainer.new()
	vbox.add_theme_constant_override(&"separation", 2)
	bar_panel.add_child(vbox)

	_prompt_label = Label.new()
	_prompt_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_prompt_label.add_theme_font_size_override(&"font_size", 13)
	_prompt_label.add_theme_color_override(&"font_color", Color(0.95, 0.90, 0.80, 1.0))
	vbox.add_child(_prompt_label)

	_status_label = Label.new()
	_status_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_status_label.add_theme_font_size_override(&"font_size", 11)
	_status_label.add_theme_color_override(&"font_color", Color(0.76, 0.82, 0.86, 0.92))
	vbox.add_child(_status_label)


func _update_prompt_text() -> void:
	if _prompt_label == null or _status_label == null or player == null:
		return
	var p_pos: Vector3 = player.global_position
	var prompt: String = "RMB/LT: Gaze | Q/LB + WASD + LMB/RT: Harp | R/D-Pad→: Cycle Song | Tab: Bookmark | J: Folio"

	if kelpie_controller != null and kelpie_controller.fsm != null:
		var fsm: MythEncounterFSM = kelpie_controller.fsm
		var st: StringName = fsm.current_state
		if InputRouter.is_instrument_ready:
			if st == MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING and fsm.is_shockwave_telegraphing:
				prompt = "SHOCKWAVE INCOMING — release [Q / LB] and Evade [C / Alt / B]!"
			elif st == MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING:
				var left_sec: float = maxf(0.0, fsm.current_phase_duration_sec - fsm.state_elapsed_sec)
				prompt = "HARP BRACED — Play Unbinding Song (bottom-left: W·Hold → A → S → D·Hold) · %.0fs" % ceilf(left_sec)
			else:
				prompt = "HARP BRACED — WASD/Stick + LMB/Space/RT (see bottom-left Compass Diamonds)"
		elif st == MythEncounterFSM.STATE_CALLING_RITE:
			prompt = "The Kelpie answers — climb onto the Upper Dry Basalt Shelf!"
		elif st == MythEncounterFSM.STATE_SURGE_WAVE:
			if fsm.glamour_broken:
				prompt = "Disguise broken! Stay on Upper Dry Basalt until the surge passes — Unbinding Song next."
			else:
				prompt = "Surge rising! Mantle [Space / A] onto Upper Dry Basalt and wait for the water to recede."
		elif st == MythEncounterFSM.STATE_LULL_APPROACH:
			var req_tool: StringName = kelpie_controller.encounter_config.required_tool_item_id if kelpie_controller.encounter_config != null else &"rowan_ash_waxed_cord"
			var max_range: float = kelpie_controller.encounter_config.guided_tool_range_m if kelpie_controller.encounter_config != null else 6.5
			var dist_m: float = p_pos.distance_to(kelpie_controller.lull_approach_world_pos)
			if WorldState.equipped_belt_item_id != req_tool or WorldState.get_item_count(req_tool) <= 0:
				prompt = "Carry Rowan-Ash Waxed Cord on your belt (Folio [J] or craft at Old Mairi's hearth)!"
			elif dist_m <= max_range:
				prompt = "[LMB / RT] Cast Rowan-Ash Waxed Cord NOW to break the Kelpie's disguise!"
			else:
				prompt = "Step onto the lower basalt rim (%.1fm away) and press [LMB / RT] to cast the Waxed Cord!" % dist_m
		elif st == MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING:
			if fsm.is_shockwave_telegraphing:
				prompt = "SHOCKWAVE BACKLASH — Evade [C / Alt / B] or pull west behind the cairn!"
			else:
				var open_left: float = maxf(0.0, fsm.current_phase_duration_sec - fsm.state_elapsed_sec)
				prompt = "Disguise broken! Hold [Q / LB] on dry basalt to play the Unbinding Song (%.0fs)" % ceilf(open_left)

	for fnode: ForageNode in forage_nodes:
		if fnode != null and fnode.can_harvest() and fnode.is_player_in_range(p_pos):
			prompt = "[E / Y] Gather %s (+%d)" % [fnode.display_name, fnode.yield_count]
			break

	if old_mairi_rig != null and p_pos.distance_to(old_mairi_rig.global_position) <= INTERACT_RADIUS_M:
		prompt = "[E / Y] Speak with Old Mairi"
	elif hearth_anchor != null and p_pos.distance_to(hearth_anchor.global_position) <= INTERACT_RADIUS_M:
		prompt = "[E / Y] Sit at Hearthstone to Craft Rowan-Ash Waxed Cord"

	_prompt_label.text = prompt
	var surf_str: String = String(player.current_surface.surface_id) if player.current_surface != null else "DRY_BASALT"
	_status_label.text = "%s  |  %s  |  Surface: %s" % [_last_event_text, String(kelpie_controller.fsm.current_state), surf_str]
