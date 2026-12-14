class_name LochMorDomain
extends Node3D

## M1.3 Loch Mór Broad Moorland Valley Whitebox Domain (SPEC.md §6.3, ADR-011, ADR-012, ADR-014).
## Hosts the full ~340x340 m playable glen inside a <= 512x512 m DomainCell:
## Arrival Ridge (+24m VistaVolume) -> 24 deg Loose Scree -> Old Mairi's Croft (+8m)
## -> Rowan Mantle Shelves (+11.6m) -> White-Stone Perimeter & Sheep (+3.2m)
## -> Dry-Stone Recovery Cairn (+2.6m) -> Bog-Salt Pockets (+1.1m)
## -> Two-Tier Stepped Basalt Promontory (+1.65m / +0.65m) -> 1.75m Mire Margin -> Star-Swallowed Tarn (0.0m).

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

@onready var world_env: WorldEnvironment = $WorldEnvironment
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

var old_mairi_rig: Node3D = null
var hearth_anchor: Node3D = null
var dry_cairn_marker: Marker3D = null
var surge_water_mesh: MeshInstance3D = null
var lower_rim_mesh: MeshInstance3D = null
var star_glamour_root: Node3D = null
var sheep_herd_root: Node3D = null
var forage_nodes: Array[ForageNode] = []
var clue_anchors: Dictionary[StringName, ClueAnchor] = {}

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
	_build_loch_mor_geometry()
	_configure_domain_and_subsystems()
	_build_prompt_hud()
	_connect_signals()

	# Start player on Arrival Ridge looking down-valley toward Old Mairi's warm croft light
	if player != null:
		player.global_position = RIDGE_SPAWN_POS
		player.velocity = Vector3.ZERO
		player.set_debug_readout_visible(false)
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
	_idle_time_sec += maxf(0.0, delta)

	if old_mairi_rig != null and not parley_controller.is_parley_active:
		parley_controller.step_living_rig(old_mairi_rig, _idle_time_sec)

	if player != null:
		var p_pos: Vector3 = player.global_position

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

	# Register terrain splatmap fallback zones
	terrain_tile.default_surface_id = &"HEATHER_MOOR"
	terrain_tile.clear_zones()
	terrain_tile.register_zone(Rect2(98.0, -24.0, 1.75, 68.0), &"MIRE_MARGIN")
	terrain_tile.register_zone(Rect2(99.75, -24.0, 80.0, 68.0), &"LETHAL_BOG_TARN")
	terrain_tile.register_zone(Rect2(60.0, -32.0, 38.0, 84.0), &"WET_PEAT")

	surface_provider.domain_cell = domain_cell

	if player != null:
		tool_applicator.set_player_node(player)
		instrument_controller.set_emitter_node(player)
		breadcrumb_driver.bind_sources(player, surface_provider)
		if player.camera_controller != null:
			player.camera_controller.set_world_environment(world_env)
			parley_controller.set_camera_controller(player.camera_controller)

	parley_controller.set_crofter_rig(old_mairi_rig)
	kelpie_controller.bind_scene_nodes(
		player,
		domain_cell,
		player.camera_controller if player != null else null,
		tool_applicator,
		folio_controller,
		star_glamour_root,
		sheep_herd_root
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


func _on_myth_state_changed(_myth_id: StringName, _prev: StringName, next_state: StringName) -> void:
	match next_state:
		MythEncounterFSM.STATE_CALLING_RITE:
			_last_event_text = "The water stirs—something answers your Calling Song!"
		MythEncounterFSM.STATE_SURGE_WAVE:
			_last_event_text = "Surge rising! Mantle up to the dry basalt shelf!"
		MythEncounterFSM.STATE_LULL_APPROACH:
			_last_event_text = "Water recedes—step onto the lower rim and apply the Rowan-Ash Waxed Cord!"
		MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING:
			_last_event_text = "Glamour broken! Brace on dry rock and play the Unbinding Song!"
		MythEncounterFSM.STATE_RESOLVED_GLEN:
			_last_event_text = "Loch Mór is unbound—the dark water reflects true sky once more."
		MythEncounterFSM.STATE_THRESHOLD_RECOVERY:
			_last_event_text = "Pulled under—waking chilled at the dry stone cairn."
		MythEncounterFSM.STATE_DORMANT_INVESTIGATION:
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


## --- Procedural Metric Whitebox Construction (Zero Shader Look-Dev) ---

func _build_loch_mor_geometry() -> void:
	var geo_root: Node3D = Node3D.new()
	geo_root.name = "LochMorWhitebox"
	domain_cell.add_child(geo_root)

	var mat_basalt: StandardMaterial3D = _make_mat(Color(0.55, 0.58, 0.61, 1.0), 0.85)
	var mat_lichen: StandardMaterial3D = _make_mat(Color(0.81, 0.84, 0.75, 1.0), 0.78)
	var mat_lower_rim: StandardMaterial3D = _make_mat(Color(0.62, 0.65, 0.67, 1.0), 0.80)
	var mat_scree: StandardMaterial3D = _make_mat(Color(0.49, 0.47, 0.43, 1.0), 0.94)
	var mat_heather: StandardMaterial3D = _make_mat(Color(0.32, 0.38, 0.29, 1.0), 0.92)
	var mat_trail: StandardMaterial3D = _make_mat(Color(0.74, 0.69, 0.54, 1.0), 0.88)
	var mat_peat: StandardMaterial3D = _make_mat(Color(0.22, 0.18, 0.14, 1.0), 0.66)
	var mat_mire: StandardMaterial3D = _make_mat(Color(0.14, 0.12, 0.10, 1.0), 0.34)
	var mat_tarn_bed: StandardMaterial3D = _make_mat(Color(0.05, 0.07, 0.09, 1.0), 0.25)
	var mat_white_stone: StandardMaterial3D = _make_mat(Color(0.89, 0.90, 0.86, 1.0), 0.80)
	var mat_croft_wall: StandardMaterial3D = _make_mat(Color(0.38, 0.36, 0.34, 1.0), 0.90)
	var mat_amber_glow: StandardMaterial3D = _make_mat(Color(0.98, 0.62, 0.20, 1.0), 0.30, true, Color(1.0, 0.58, 0.16, 1.0), 2.8)
	var mat_rowan_bark: StandardMaterial3D = _make_mat(Color(0.45, 0.27, 0.16, 1.0), 0.85)
	var mat_rowan_berries: StandardMaterial3D = _make_mat(Color(0.76, 0.24, 0.16, 1.0), 0.72)
	var mat_bogsalt: StandardMaterial3D = _make_mat(Color(0.82, 0.91, 0.94, 1.0), 0.48)
	var mat_sheep: StandardMaterial3D = _make_mat(Color(0.86, 0.85, 0.80, 1.0), 0.90)
	var mat_crag: StandardMaterial3D = _make_mat(Color(0.36, 0.41, 0.45, 1.0), 0.92)

	# 1. ARRIVAL RIDGE (+24.0 m) + VistaVolume + Distant Moorland Crags
	var _ridge: StaticBody3D = _add_slab(geo_root, "ArrivalRidgeDeck", Vector3(-130.0, 23.5, -90.0), Vector3(22.0, 1.0, 22.0), &"DRY_BASALT", mat_basalt, 3)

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

	# Distant Romantic highland crags framing the eastern & northern valley horizon
	_add_visual_box(geo_root, "DistantCragEast", Vector3(225.0, 32.0, 10.0), Vector3(36.0, 68.0, 190.0), mat_crag)
	_add_visual_box(geo_root, "DistantCragNorth", Vector3(40.0, 28.0, -145.0), Vector3(240.0, 58.0, 34.0), mat_crag)
	_add_visual_box(geo_root, "DistantCragSouth", Vector3(20.0, 22.0, 145.0), Vector3(240.0, 46.0, 32.0), mat_crag)

	# 2. LOOSE SCREE DESCENT (>22 deg, exact 24 deg slope) from Arrival Ridge down toward Mid-Valley
	_add_ramp_between(geo_root, "LooseScreeDescent", Vector3(-121.0, 24.0, -82.0), Vector3(-92.0, 11.0, -61.0), 12.0, &"LOOSE_SCREE", mat_scree, 3)
	var _mid_ledge: StaticBody3D = _add_slab(geo_root, "MidValleyLanding", Vector3(-86.0, 10.5, -56.0), Vector3(24.0, 1.0, 22.0), &"HEATHER_MOOR", mat_heather, 3)

	# Gentle Sheep Trail descending from Mid-Valley Landing (-78, 11, -50) to Croft Yard (-22, 8, -14)
	_add_ramp_between(geo_root, "SheepTrailUpper", Vector3(-80.0, 11.0, -51.0), Vector3(-22.0, 8.0, -14.0), 9.0, &"SHEEP_TRAIL", mat_trail, 3)

	# Broad Moorland floor surrounding the Croft & Mid-Glen (sunk 0.10m below Dry Basalt pads to eliminate Z-fighting,
	# and ending cleanly at X = 0.0 so SheepTrailMid ascends unobstructed right onto CroftYardPad)
	var _west_moor: StaticBody3D = _add_slab(geo_root, "WestMoorFloor", Vector3(-41.0, 7.40, 16.0), Vector3(82.0, 1.0, 106.0), &"HEATHER_MOOR", mat_heather, 3)

	# 3. OLD MAIRI'S CROFT (+8.0 m) + Warm Amber Window + HearthInteriorVolume
	var _croft_pad: StaticBody3D = _add_slab(geo_root, "CroftYardPad", Vector3(-12.0, 7.5, -8.0), Vector3(24.0, 1.0, 22.0), &"DRY_BASALT", mat_basalt, 3)
	_build_croft_shell(geo_root, mat_croft_wall, mat_amber_glow)

	# 4. ROWAN MANTLE SHELVES (+11.6 m SW of Croft): Two stepped +1.8 m pale-lichen CLIMBABLE_LEDGE shelves
	var _rowan_base: StaticBody3D = _add_slab(geo_root, "RowanApproachPad", Vector3(-46.0, 7.5, 22.0), Vector3(30.0, 1.0, 16.0), &"DRY_BASALT", mat_basalt, 3)
	# Shelf 1: +1.8 m above +8.0 m = +9.8 m top (thickness 1.8 m, center y = 8.9)
	var _shelf1: StaticBody3D = _add_slab(geo_root, "RowanMantleShelf_1", Vector3(-46.0, 8.9, 32.0), Vector3(32.0, 1.8, 8.0), &"DRY_BASALT", mat_lichen, 11)
	# Shelf 2: +1.8 m above +9.8 m = +11.6 m top (thickness 1.8 m, center y = 10.7)
	var _shelf2: StaticBody3D = _add_slab(geo_root, "RowanMantleShelf_2", Vector3(-44.0, 10.7, 44.0), Vector3(32.0, 1.8, 16.0), &"DRY_BASALT", mat_lichen, 11)

	_add_forage_node(geo_root, "RowanTree_1", Vector3(-46.0, 11.6, 42.0), &"ing_rowan_bark", "Rowan Bark", 1, mat_rowan_bark, mat_rowan_berries, true)
	_add_forage_node(geo_root, "RowanTree_2", Vector3(-34.0, 11.6, 48.0), &"ing_rowan_bark", "Rowan Bark", 1, mat_rowan_bark, mat_rowan_berries, true)
	_add_forage_node(geo_root, "RowanTree_3", Vector3(-56.0, 9.8, 32.0), &"ing_rowan_bark", "Rowan Bark", 1, mat_rowan_bark, mat_rowan_berries, true)

	# 5. SHEEP TRAIL FROM CROFT (+8.0 m at X=0) DOWN TO WHITE-STONE TERRACE (+3.2 m at X=28)
	_add_ramp_between(geo_root, "SheepTrailMid", Vector3(-0.5, 8.0, -4.0), Vector3(29.0, 3.2, 12.0), 10.0, &"SHEEP_TRAIL", mat_trail, 3)
	var _white_terrace: StaticBody3D = _add_slab(geo_root, "WhiteStoneTerrace", Vector3(44.0, 2.7, 7.0), Vector3(32.0, 1.0, 42.0), &"HEATHER_MOOR", mat_heather, 3)
	var _trail_strip: StaticBody3D = _add_slab(geo_root, "WhiteStoneTrailStrip", Vector3(46.0, 3.22, 12.0), Vector3(28.0, 0.08, 6.0), &"SHEEP_TRAIL", mat_trail, 3)

	# Pale limestone arc (+25% luminance contrast) marking the White-Stone Perimeter
	var stone_root: Node3D = Node3D.new()
	stone_root.name = "WhiteStonePerimeterArc"
	geo_root.add_child(stone_root)
	for i: int in range(9):
		var z_pos: float = -6.0 + float(i) * 4.8
		var x_arc: float = 44.5 + sin((float(i) / 8.0) * PI) * 2.8
		_add_visual_box(stone_root, "WhiteStone_%d" % i, Vector3(x_arc, 3.42, z_pos), Vector3(0.75, 0.44, 0.75), mat_white_stone)

	# Sheep Herd refusing to cross the White-Stone Perimeter
	sheep_herd_root = Node3D.new()
	sheep_herd_root.name = "SheepHerd"
	sheep_herd_root.position = Vector3(39.0, 3.2, 14.0)
	geo_root.add_child(sheep_herd_root)
	var sheep_offsets: Array[Vector3] = [
		Vector3(0.0, 0.42, 0.0),
		Vector3(-2.2, 0.42, -3.5),
		Vector3(1.1, 0.42, -5.8),
		Vector3(-1.4, 0.42, 4.2),
		Vector3(0.8, 0.42, 6.4),
	]
	for s_idx: int in range(sheep_offsets.size()):
		_add_visual_box(sheep_herd_root, "Sheep_%d" % s_idx, sheep_offsets[s_idx], Vector3(1.05, 0.75, 0.62), mat_sheep)

	_add_clue_anchor(geo_root, &"clue_sheep_line", Vector3(43.0, 3.85, 14.0), 28.0)

	# 6. DRY-STONE RECOVERY CAIRN (+2.6 m, cairn_loch_mor_south)
	var _cairn_pad: StaticBody3D = _add_slab(geo_root, "RecoveryCairnKnoll", Vector3(52.0, 2.1, 36.0), Vector3(18.0, 1.0, 18.0), &"DRY_BASALT", mat_basalt, 3)
	_add_ramp_between(geo_root, "WhiteStonesToCairnRamp", Vector3(49.0, 3.2, 26.5), Vector3(51.0, 2.6, 30.5), 10.0, &"SHEEP_TRAIL", mat_trail, 3)
	_add_ramp_between(geo_root, "CairnToPromontoryRamp", Vector3(58.0, 2.6, 32.0), Vector3(77.0, 1.65, 16.0), 8.0, &"DRY_BASALT", mat_basalt, 3)

	var cairn_pillar: MeshInstance3D = MeshInstance3D.new()
	cairn_pillar.name = "DryStoneCairnMesh"
	var cyl: CylinderMesh = CylinderMesh.new()
	cyl.top_radius = 0.32
	cyl.bottom_radius = 0.58
	cyl.height = 1.45
	cairn_pillar.mesh = cyl
	cairn_pillar.position = Vector3(50.2, 3.32, 36.0)
	cairn_pillar.material_override = mat_white_stone
	geo_root.add_child(cairn_pillar)

	dry_cairn_marker = Marker3D.new()
	dry_cairn_marker.name = "DryCairnSpawn"
	dry_cairn_marker.position = Vector3(52.4, 2.68, 36.0)
	geo_root.add_child(dry_cairn_marker)

	# 7. LOWER GLEN WET PEAT APPROACH + 3 SHORELINE BOG-SALT POCKETS (+1.1 m dry basalt edges)
	_add_ramp_between(geo_root, "WhiteStonesToUpperShelf", Vector3(58.0, 3.2, 10.0), Vector3(76.5, 1.65, 10.0), 10.0, &"SHEEP_TRAIL", mat_trail, 3)
	var _peat_north: StaticBody3D = _add_slab(geo_root, "ShorelinePeatNorth", Vector3(78.0, 0.50, -16.0), Vector3(36.0, 1.0, 34.0), &"WET_PEAT", mat_peat, 3)
	var _peat_south: StaticBody3D = _add_slab(geo_root, "ShorelinePeatSouth", Vector3(79.0, 0.50, 38.0), Vector3(36.0, 1.0, 30.0), &"WET_PEAT", mat_peat, 3)
	_add_ramp_between(geo_root, "UpperShelfToPeatNorth", Vector3(81.0, 1.65, 1.5), Vector3(76.0, 1.00, -4.0), 8.0, &"DRY_BASALT", mat_basalt, 3)
	_add_ramp_between(geo_root, "UpperShelfToPeatSouth", Vector3(81.0, 1.65, 18.5), Vector3(78.0, 1.00, 25.0), 8.0, &"DRY_BASALT", mat_basalt, 3)

	# Dry basalt stepping stones for the 3 Bog-Salt clusters
	var _bs_pad1: StaticBody3D = _add_slab(geo_root, "BogSaltRock_1", Vector3(68.0, 0.6, -22.0), Vector3(7.0, 1.0, 7.0), &"DRY_BASALT", mat_basalt, 3)
	var _bs_pad2: StaticBody3D = _add_slab(geo_root, "BogSaltRock_2", Vector3(74.0, 0.6, 40.0), Vector3(7.0, 1.0, 7.0), &"DRY_BASALT", mat_basalt, 3)
	var _bs_pad3: StaticBody3D = _add_slab(geo_root, "BogSaltRock_3", Vector3(92.0, 0.6, 46.0), Vector3(7.0, 1.0, 7.0), &"DRY_BASALT", mat_basalt, 3)

	_add_forage_node(geo_root, "BogSaltPocket_1", Vector3(68.0, 1.1, -22.0), &"ing_bog_salt", "Bog-Salt", 1, mat_basalt, mat_bogsalt, false)
	_add_forage_node(geo_root, "BogSaltPocket_2", Vector3(74.0, 1.1, 40.0), &"ing_bog_salt", "Bog-Salt", 1, mat_basalt, mat_bogsalt, false)
	_add_forage_node(geo_root, "BogSaltPocket_3", Vector3(92.0, 1.1, 46.0), &"ing_bog_salt", "Bog-Salt", 1, mat_basalt, mat_bogsalt, false)

	# 8. TWO-TIER STEPPED BASALT PROMONTORY (Upper Dry Shelf +1.65 m | +1.0 m Mantle Seam | Lower Rim +0.65 m)
	# Upper Dry Shelf: top at +1.65 m, always dry at peak surge (+1.15 m); layer 11 adds CLIMBABLE_LEDGE on the +1.0 m step
	var _upper_shelf: StaticBody3D = _add_slab(geo_root, "UpperDryBasaltShelf", Vector3(83.0, 0.825, 10.0), Vector3(14.0, 1.65, 18.0), &"DRY_BASALT", mat_basalt, 11)
	# Pale-lichen cap strip along the eastern +1.0 m mantle lip (X = 89.65, top = 1.67)
	_add_visual_box(geo_root, "PromontoryLichenMantleLip", Vector3(89.65, 1.66, 10.0), Vector3(0.75, 0.06, 16.5), mat_lichen)

	# Lower Basalt Rim: top at +0.65 m (X 90..98, Z 3..17) — floods dynamically to SURGE_FLOODED during SURGE_WAVE!
	var lower_body: StaticBody3D = _add_slab(geo_root, "LowerBasaltRim", Vector3(94.0, 0.325, 10.0), Vector3(8.0, 0.65, 14.0), &"DRY_BASALT", mat_lower_rim, 3)
	lower_rim_mesh = lower_body.get_node_or_null("Mesh") as MeshInstance3D

	# Backwards Hoofprints decal blocks leading off the lower rim into the dark water + ClueAnchor 3
	var hoof_mat: StandardMaterial3D = _make_mat(Color(0.08, 0.08, 0.09, 1.0), 0.45)
	for h_idx: int in range(5):
		var hx: float = 91.2 + float(h_idx) * 1.4
		var hz: float = 9.4 + (0.35 if h_idx % 2 == 0 else -0.35)
		_add_visual_box(geo_root, "BackwardsHoofprint_%d" % h_idx, Vector3(hx, 0.67, hz), Vector3(0.32, 0.04, 0.24), hoof_mat)
	_add_clue_anchor(geo_root, &"clue_backwards_tracks", Vector3(93.5, 0.85, 10.0), 22.0)

	# 9. MANDATORY 1.75 m MIRE_MARGIN + STAR-SWALLOWED TARN (75 x 60 m centered at X +138, Z +10)
	var _mire_front: StaticBody3D = _add_slab(geo_root, "MireMarginCollar", Vector3(98.875, -0.44, 10.0), Vector3(1.75, 1.0, 62.0), &"MIRE_MARGIN", mat_mire, 3)
	var _tarn_bed: StaticBody3D = _add_slab(geo_root, "StarTarnLethalBed", Vector3(138.0, -1.25, 10.0), Vector3(76.5, 1.0, 62.0), &"LETHAL_BOG_TARN", mat_tarn_bed, 3)

	# Dynamic surge water plane covering tarn + lower basalt rim
	surge_water_mesh = MeshInstance3D.new()
	surge_water_mesh.name = "DynamicSurgeWaterPlane"
	var w_plane: PlaneMesh = PlaneMesh.new()
	w_plane.size = Vector2(92.0, 76.0)
	surge_water_mesh.mesh = w_plane
	surge_water_mesh.position = Vector3(134.0, 0.0, 10.0)
	var water_mat: StandardMaterial3D = StandardMaterial3D.new()
	water_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	water_mat.albedo_color = Color(0.06, 0.11, 0.15, 0.78)
	water_mat.roughness = 0.14
	water_mat.metallic = 0.22
	surge_water_mesh.material_override = water_mat
	geo_root.add_child(surge_water_mesh)

	# Placeholder impossible winter stars floating on the dark tarn (hidden when RESOLVED_GLEN)
	star_glamour_root = Node3D.new()
	star_glamour_root.name = "StarGlamourPoints"
	geo_root.add_child(star_glamour_root)
	var star_mat: StandardMaterial3D = _make_mat(Color(0.86, 0.94, 1.0, 1.0), 0.1, true, Color(0.82, 0.92, 1.0, 1.0), 2.5)
	var star_coords: Array[Vector3] = [
		Vector3(108.0, 0.06, 6.0),
		Vector3(114.0, 0.06, 13.5),
		Vector3(122.0, 0.06, 8.2),
		Vector3(118.0, 0.06, 18.0),
		Vector3(129.0, 0.06, 4.0),
		Vector3(135.0, 0.06, 15.0),
	]
	for st_idx: int in range(star_coords.size()):
		var sm: MeshInstance3D = MeshInstance3D.new()
		sm.name = "ImpossibleStar_%d" % st_idx
		var sp: SphereMesh = SphereMesh.new()
		sp.radius = 0.22
		sp.height = 0.08
		sm.mesh = sp
		sm.position = star_coords[st_idx]
		sm.material_override = star_mat
		star_glamour_root.add_child(sm)

	_add_clue_anchor(geo_root, &"clue_star_water", Vector3(114.0, 0.55, 10.0), 42.0)


func _build_croft_shell(parent_node: Node3D, mat_wall: StandardMaterial3D, mat_amber: StandardMaterial3D) -> void:
	var croft: Node3D = Node3D.new()
	croft.name = "OldMairiCroft"
	croft.position = CROFT_POS
	parent_node.add_child(croft)

	# Stone walls (layer 17 = WORLD_GEOMETRY | CAMERA_OCCLUDER) with open doorway facing east (+X)
	var _w_west: StaticBody3D = _add_slab(croft, "CroftWallWest", Vector3(-4.2, 2.0, 0.0), Vector3(0.45, 4.0, 7.6), &"DRY_BASALT", mat_wall, 17)
	var _w_north: StaticBody3D = _add_slab(croft, "CroftWallNorth", Vector3(0.0, 2.0, -3.8), Vector3(8.4, 4.0, 0.45), &"DRY_BASALT", mat_wall, 17)
	var _w_south: StaticBody3D = _add_slab(croft, "CroftWallSouth", Vector3(0.0, 2.0, 3.8), Vector3(8.4, 4.0, 0.45), &"DRY_BASALT", mat_wall, 17)
	var _w_east_n: StaticBody3D = _add_slab(croft, "CroftPillarNE", Vector3(4.2, 2.0, -2.5), Vector3(0.45, 4.0, 2.4), &"DRY_BASALT", mat_wall, 17)
	var _w_east_s: StaticBody3D = _add_slab(croft, "CroftPillarSE", Vector3(4.2, 2.0, 2.5), Vector3(0.45, 4.0, 2.4), &"DRY_BASALT", mat_wall, 17)
	var _lintel: StaticBody3D = _add_slab(croft, "CroftLintel", Vector3(4.2, 3.45, 0.0), Vector3(0.45, 1.1, 2.8), &"DRY_BASALT", mat_wall, 17)
	var _roof: StaticBody3D = _add_slab(croft, "CroftRoof", Vector3(0.0, 4.15, 0.0), Vector3(9.2, 0.35, 8.4), &"DRY_BASALT", mat_wall, 17)

	# Glowing Warm Amber Window facing NW toward Arrival Ridge (-130, +24, -90) — visible across 145 m mist!
	_add_visual_box(croft, "AmberWindowBeaconNW", Vector3(-4.48, 2.35, -1.6), Vector3(0.18, 1.5, 2.1), mat_amber)
	_add_visual_box(croft, "AmberWindowBeaconN", Vector3(-1.4, 2.35, -4.08), Vector3(2.1, 1.5, 0.18), mat_amber)

	var window_light: OmniLight3D = OmniLight3D.new()
	window_light.name = "CroftWindowAmberLight"
	window_light.position = Vector3(-5.8, 2.6, -5.2)
	window_light.light_color = Color(1.0, 0.64, 0.25, 1.0)
	window_light.light_energy = 6.0
	window_light.omni_range = 32.0
	croft.add_child(window_light)

	# Interior Hearthstone + warm firelight
	hearth_anchor = Node3D.new()
	hearth_anchor.name = "HearthStoneAnchor"
	hearth_anchor.position = Vector3(-2.6, 0.0, -0.4)
	croft.add_child(hearth_anchor)

	_add_visual_box(hearth_anchor, "HearthBase", Vector3(0.0, 0.38, 0.0), Vector3(1.5, 0.76, 1.6), mat_wall)
	var ember: MeshInstance3D = MeshInstance3D.new()
	ember.name = "HearthEmbers"
	var sp: SphereMesh = SphereMesh.new()
	sp.radius = 0.38
	sp.height = 0.45
	ember.mesh = sp
	ember.position = Vector3(0.0, 0.85, 0.0)
	ember.material_override = mat_amber
	hearth_anchor.add_child(ember)

	var hearth_light: OmniLight3D = OmniLight3D.new()
	hearth_light.name = "CroftHearthInteriorLight"
	hearth_light.position = Vector3(-1.2, 1.9, 0.0)
	hearth_light.light_color = Color(1.0, 0.62, 0.26, 1.0)
	hearth_light.light_energy = 4.2
	hearth_light.omni_range = 14.0
	croft.add_child(hearth_light)

	# HearthInteriorVolume extended past doorway threshold (LESSONS.md)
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

	# Living Painterly Old Mairi Rig (Torso, Head, StirArm)
	old_mairi_rig = Node3D.new()
	old_mairi_rig.name = "OldMairiRig"
	old_mairi_rig.position = Vector3(-0.6, 0.0, 1.5)
	croft.add_child(old_mairi_rig)

	var shawl_mat: StandardMaterial3D = _make_mat(Color(0.36, 0.24, 0.17, 1.0), 0.85)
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
	base_mat: StandardMaterial3D,
	harvest_mat: StandardMaterial3D,
	is_tree: bool
) -> void:
	var fnode: ForageNode = ForageNode.new()
	fnode.name = node_name
	fnode.position = pos
	fnode.ingredient_id = ingredient_id
	fnode.display_name = display_name
	fnode.yield_count = yield_count
	parent_node.add_child(fnode)

	if is_tree:
		var trunk: MeshInstance3D = MeshInstance3D.new()
		trunk.name = "Trunk"
		var cyl: CylinderMesh = CylinderMesh.new()
		cyl.top_radius = 0.16
		cyl.bottom_radius = 0.24
		cyl.height = 2.6
		trunk.mesh = cyl
		trunk.position = Vector3(0.0, 1.3, 0.0)
		trunk.material_override = base_mat
		fnode.add_child(trunk)

		var canopy: MeshInstance3D = MeshInstance3D.new()
		canopy.name = "HarvestVisual"
		var sph: SphereMesh = SphereMesh.new()
		sph.radius = 1.05
		sph.height = 1.6
		canopy.mesh = sph
		canopy.position = Vector3(0.0, 2.75, 0.0)
		canopy.material_override = harvest_mat
		fnode.add_child(canopy)
	else:
		var crust: MeshInstance3D = MeshInstance3D.new()
		crust.name = "HarvestVisual"
		var box: BoxMesh = BoxMesh.new()
		box.size = Vector3(1.1, 0.34, 0.9)
		crust.mesh = box
		crust.position = Vector3(0.0, 0.18, 0.0)
		crust.material_override = harvest_mat
		fnode.add_child(crust)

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
	mat: StandardMaterial3D,
	layer_mask: int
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
	body.add_child(mesh_inst)

	return body


func _add_ramp_between(
	parent_node: Node3D,
	node_name: String,
	top_pt: Vector3,
	bot_pt: Vector3,
	width_m: float,
	surface_id: StringName,
	mat: StandardMaterial3D,
	layer_mask: int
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
	body.add_child(mesh_inst)


func _add_visual_box(
	parent_node: Node3D,
	node_name: String,
	pos: Vector3,
	box_size: Vector3,
	mat: StandardMaterial3D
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
	var prompt: String = "RMB/LT: Listening Gaze | Q/LB + WASD + LMB/RT: Harp | Tab: Quick Bookmark | J: Folio"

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
