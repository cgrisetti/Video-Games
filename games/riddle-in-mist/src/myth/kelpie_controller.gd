class_name KelpieController
extends Node3D

## World-space Loch Mór Kelpie encounter orchestrator (ADR-011, ADR-012, SPEC.md §6).
## Bridges MythEncounterFSM, DomainCell dynamic surge water, GuidedToolApplicator,
## WayfarerFolioController hazard tuck, CameraController Contest_Hazard tether,
## whitebox Kelpie silhouette + shockwave backlash ring, and <30 s Threshold Recovery wake-up.

const DEFAULT_CONFIG_PATH: String = "res://data/myths/kelpie_loch_mor.tres"
const KELPIE_TARGET_ID: StringName = &"kelpie_loch_mor"

@export var encounter_config: MythEncounterConfig = null
@export var dormant_world_pos: Vector3 = Vector3(132.0, 0.25, 10.0)
@export var lull_approach_world_pos: Vector3 = Vector3(97.2, 0.85, 10.0)
@export var promontory_center_pos: Vector3 = Vector3(92.0, 1.0, 10.0)
@export var rite_interact_radius_m: float = 28.0
@export var white_stone_disengage_x: float = 42.0
@export var safe_cairn_cover_x: float = 60.0

var fsm: MythEncounterFSM = MythEncounterFSM.new()
var last_motif_feedback: String = ""

var _player: PlayerController = null
var _domain_cell: DomainCell = null
var _camera_controller: CameraController = null
var _tool_applicator: GuidedToolApplicator = null
var _folio_controller: WayfarerFolioController = null
var _star_glamour_node: Node3D = null
var _sheep_herd_node: Node3D = null
var _sheep_resolved_offset: Vector3 = Vector3(16.0, -1.8, 2.0)

var _kelpie_rig: Node3D = null
var _kelpie_body_mesh: MeshInstance3D = null
var _glamour_crown: Node3D = null
var _snare_cord_ring: MeshInstance3D = null
var _shockwave_ring: MeshInstance3D = null
var _recovery_layer: CanvasLayer = null
var _recovery_rect: ColorRect = null
var _recovery_title_label: Label = null
var _recovery_body_label: Label = null

var _anim_time: float = 0.0
var _repositioned_for_current_recovery: bool = false
var _sheep_base_pos: Vector3 = Vector3.ZERO
var _sheep_base_cached: bool = false


func _ready() -> void:
	if encounter_config == null and ResourceLoader.exists(DEFAULT_CONFIG_PATH):
		var loaded: Resource = load(DEFAULT_CONFIG_PATH)
		if loaded is MythEncounterConfig:
			encounter_config = loaded as MythEncounterConfig
	if encounter_config == null:
		encounter_config = MythEncounterConfig.new()

	fsm.configure(encounter_config, WorldState.difficulty_config)
	_build_whitebox_kelpie_rig()
	_build_recovery_curtain_ui()
	_connect_signals()
	_sync_visuals_to_state()


func _exit_tree() -> void:
	_disconnect_signals()


func bind_scene_nodes(
	player_node: PlayerController,
	domain_cell_node: DomainCell,
	camera_node: CameraController,
	tool_app: GuidedToolApplicator,
	folio_ctrl: WayfarerFolioController,
	star_glamour: Node3D = null,
	sheep_herd: Node3D = null
) -> void:
	_player = player_node
	_domain_cell = domain_cell_node
	_camera_controller = camera_node
	_tool_applicator = tool_app
	_folio_controller = folio_ctrl
	_star_glamour_node = star_glamour
	_sheep_herd_node = sheep_herd
	if _sheep_herd_node != null and not _sheep_base_cached:
		_sheep_base_pos = _sheep_herd_node.position
		_sheep_base_cached = true

	if _tool_applicator != null and encounter_config != null:
		_tool_applicator.register_target(
			KELPIE_TARGET_ID,
			lull_approach_world_pos,
			encounter_config.required_tool_item_id,
			encounter_config.domain_id,
			false,
			encounter_config.guided_tool_range_m
		)

	_sync_visuals_to_state()


func _physics_process(delta: float) -> void:
	_anim_time += maxf(0.0, delta)
	if _player == null or not is_instance_valid(_player):
		return

	var surface_id: StringName = _player.current_surface.surface_id if _player.current_surface != null else &"DRY_BASALT"
	var p_pos: Vector3 = _player.global_position
	var p_yaw: float = _camera_controller.get_movement_yaw() if _camera_controller != null else _player.rotation.y

	# 1. Lethal tarn entry -> UNPREPARED_LURE (or direct THRESHOLD_RECOVERY in active encounter)
	if surface_id == &"LETHAL_BOG_TARN" and fsm.current_state != MythEncounterFSM.STATE_RESOLVED_GLEN:
		var _lured: bool = fsm.on_entered_lethal_tarn()

	# 2. Graceful retreat west past White-Stone Perimeter
	if p_pos.x < white_stone_disengage_x and fsm.is_hazard_active() and fsm.current_state != MythEncounterFSM.STATE_UNPREPARED_LURE:
		var _disengaged: bool = fsm.on_perimeter_disengage()

	# 3. Step deterministic FSM
	var on_flooded_rim: bool = (surface_id == &"SURGE_FLOODED")
	var evade_invuln: bool = _player.vitality.is_evade_invulnerable() if _player.vitality != null else false
	var behind_safe_cover: bool = (p_pos.x <= safe_cairn_cover_x)
	fsm.step(delta, on_flooded_rim, evade_invuln, behind_safe_cover, p_pos, p_yaw)

	# 4. Animate whitebox Kelpie silhouette, shockwave ring, camera focus, & recovery curtain
	_update_visual_animation(delta)


func _connect_signals() -> void:
	if not EventBus.motif_matched.is_connected(_on_motif_matched):
		var _e1: int = EventBus.motif_matched.connect(_on_motif_matched)
	if not EventBus.guided_tool_applied.is_connected(_on_guided_tool_applied):
		var _e2: int = EventBus.guided_tool_applied.connect(_on_guided_tool_applied)
	if not EventBus.ward_disrupt_triggered.is_connected(_on_ward_disrupt_triggered):
		var _e3: int = EventBus.ward_disrupt_triggered.connect(_on_ward_disrupt_triggered)
	if not EventBus.vitality_depleted.is_connected(_on_vitality_depleted):
		var _e4: int = EventBus.vitality_depleted.connect(_on_vitality_depleted)
	if not EventBus.myth_state_changed.is_connected(_on_myth_state_changed):
		var _e5: int = EventBus.myth_state_changed.connect(_on_myth_state_changed)
	if not EventBus.myth_surge_water_changed.is_connected(_on_myth_surge_water_changed):
		var _e6: int = EventBus.myth_surge_water_changed.connect(_on_myth_surge_water_changed)
	if not fsm.damage_inflicted.is_connected(_on_fsm_damage_inflicted):
		var _e7: int = fsm.damage_inflicted.connect(_on_fsm_damage_inflicted)


func _disconnect_signals() -> void:
	if EventBus.motif_matched.is_connected(_on_motif_matched):
		EventBus.motif_matched.disconnect(_on_motif_matched)
	if EventBus.guided_tool_applied.is_connected(_on_guided_tool_applied):
		EventBus.guided_tool_applied.disconnect(_on_guided_tool_applied)
	if EventBus.ward_disrupt_triggered.is_connected(_on_ward_disrupt_triggered):
		EventBus.ward_disrupt_triggered.disconnect(_on_ward_disrupt_triggered)
	if EventBus.vitality_depleted.is_connected(_on_vitality_depleted):
		EventBus.vitality_depleted.disconnect(_on_vitality_depleted)
	if EventBus.myth_state_changed.is_connected(_on_myth_state_changed):
		EventBus.myth_state_changed.disconnect(_on_myth_state_changed)
	if EventBus.myth_surge_water_changed.is_connected(_on_myth_surge_water_changed):
		EventBus.myth_surge_water_changed.disconnect(_on_myth_surge_water_changed)
	if fsm.damage_inflicted.is_connected(_on_fsm_damage_inflicted):
		fsm.damage_inflicted.disconnect(_on_fsm_damage_inflicted)


func _is_player_on_dry_promontory_basalt() -> bool:
	if _player == null or not is_instance_valid(_player):
		return false
	var dist: float = _player.global_position.distance_to(promontory_center_pos)
	if dist > rite_interact_radius_m:
		return false
	if _player.current_surface == null:
		return true
	var sid: StringName = _player.current_surface.surface_id
	return sid == &"DRY_BASALT" or sid == &"SHEEP_TRAIL" or sid == &"HEATHER_MOOR"


func _on_motif_matched(motif_id: StringName) -> void:
	last_motif_feedback = ""
	var p_pos: Vector3 = _player.global_position if _player != null else Vector3.ZERO
	var p_yaw: float = _camera_controller.get_movement_yaw() if _camera_controller != null else 0.0
	var on_dry_basalt: bool = _is_player_on_dry_promontory_basalt()
	var accepted: bool = fsm.on_motif_matched(motif_id, on_dry_basalt, p_pos, p_yaw)
	if accepted or encounter_config == null:
		return

	var calling_id: StringName = encounter_config.calling_motif.motif_id if encounter_config.calling_motif != null else &""
	var unbinding_id: StringName = encounter_config.unbinding_motif.motif_id if encounter_config.unbinding_motif != null else &""
	var st: StringName = fsm.current_state

	if st == MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING:
		if motif_id == unbinding_id and not on_dry_basalt:
			last_motif_feedback = "Move onto dry basalt rock and play the Unbinding Song!"
			EventBus.folio_notification_requested.emit("Dry Rock Needed", "Step onto dry basalt for the Unbinding Song")
		elif motif_id == calling_id:
			last_motif_feedback = "The Kelpie's disguise is broken — play the Unbinding Song now!"
			EventBus.folio_notification_requested.emit("Wrong Song", "Play the Unbinding Song while its disguise is broken")
	elif st == MythEncounterFSM.STATE_SURGE_WAVE and motif_id == unbinding_id:
		last_motif_feedback = "Wait on the upper basalt shelf until the surge wave recedes, then play the Unbinding Song."
	elif st == MythEncounterFSM.STATE_LULL_APPROACH and motif_id == unbinding_id:
		last_motif_feedback = "Break the Kelpie's disguise with the Waxed Cord [LMB/RT] before playing the Unbinding Song!"
	elif st == MythEncounterFSM.STATE_DORMANT_INVESTIGATION and motif_id == calling_id and not on_dry_basalt:
		var dist: float = p_pos.distance_to(promontory_center_pos)
		if dist <= rite_interact_radius_m + 18.0:
			last_motif_feedback = "Step onto the dry basalt promontory overlooking Loch Mór to play the Calling Song."


func _on_guided_tool_applied(item_id: StringName, target_id: StringName, succeeded: bool) -> void:
	if target_id != KELPIE_TARGET_ID and target_id != &"":
		return
	var accepted: bool = fsm.on_guided_tool_applied(item_id, succeeded)
	if _player != null and _player.audio_director != null:
		if accepted:
			_player.audio_director.play_cue(&"ward_disrupt", -7.0, 1.12)
		elif not succeeded:
			_player.audio_director.play_cue(&"mantle_reject", -11.0, 0.94)


func _on_ward_disrupt_triggered() -> void:
	var _accepted: bool = fsm.on_ward_disrupt()


func _on_vitality_depleted() -> void:
	var _accepted: bool = fsm.on_vitality_depleted()


func _on_fsm_damage_inflicted(amount_hits: float, _reason: StringName) -> void:
	if _player != null and _player.vitality != null:
		var _dealt: bool = _player.vitality.apply_damage(amount_hits, true)


func _on_myth_surge_water_changed(domain_id: StringName, water_height_y: float) -> void:
	if encounter_config != null and domain_id != encounter_config.domain_id:
		return
	if _domain_cell != null:
		_domain_cell.set_surge_water_height_immediate(water_height_y)


func _on_myth_state_changed(myth_id: StringName, prev_state: StringName, next_state: StringName) -> void:
	if encounter_config != null and myth_id != encounter_config.myth_id:
		return

	if next_state == MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING:
		if encounter_config != null and encounter_config.unbinding_motif != null and encounter_config.unbinding_motif.motif_id != &"":
			WorldState.set_active_song(encounter_config.unbinding_motif.motif_id)
		if prev_state == MythEncounterFSM.STATE_LULL_APPROACH:
			EventBus.folio_notification_requested.emit(
				"Disguise Broken",
				"Hold Q/LB on dry basalt — play Unbinding Song"
			)
	elif next_state == MythEncounterFSM.STATE_THRESHOLD_RECOVERY:
		_repositioned_for_current_recovery = false
		_teleport_player_to_cairn()
	elif next_state == MythEncounterFSM.STATE_DORMANT_INVESTIGATION:
		_repositioned_for_current_recovery = false
		if _player != null and _player.vitality != null:
			_player.vitality.restore_full()

	_sync_visuals_to_state()


func _teleport_player_to_cairn() -> void:
	if _repositioned_for_current_recovery or _player == null or _domain_cell == null:
		return
	_repositioned_for_current_recovery = true
	var spawn_pos: Vector3 = _domain_cell.get_dry_cairn_spawn_position()
	_player.global_position = spawn_pos
	_player.velocity = Vector3.ZERO
	if _camera_controller != null:
		_camera_controller.yaw_rad = -PI * 0.5
		_camera_controller.pitch_rad = deg_to_rad(-8.0)


func _sync_visuals_to_state() -> void:
	var st: StringName = fsm.current_state
	var hazard: bool = fsm.is_hazard_active()

	if _folio_controller != null:
		_folio_controller.set_hazard_state(hazard)

	if _tool_applicator != null:
		var window_open: bool = (st == MythEncounterFSM.STATE_LULL_APPROACH)
		_tool_applicator.set_target_window_open(window_open)

	if _camera_controller != null:
		var contest_cam: bool = (
			st == MythEncounterFSM.STATE_SURGE_WAVE
			or st == MythEncounterFSM.STATE_LULL_APPROACH
			or st == MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING
		)
		var focus_pos: Vector3 = _kelpie_rig.global_position if _kelpie_rig != null else lull_approach_world_pos
		_camera_controller.set_contest_hazard(contest_cam, focus_pos)

	if _glamour_crown != null:
		_glamour_crown.visible = (not fsm.glamour_broken) and (st != MythEncounterFSM.STATE_RESOLVED_GLEN)

	if _snare_cord_ring != null:
		_snare_cord_ring.visible = fsm.glamour_broken and (st != MythEncounterFSM.STATE_RESOLVED_GLEN)

	if _star_glamour_node != null:
		_star_glamour_node.visible = (st != MythEncounterFSM.STATE_RESOLVED_GLEN)

	if _sheep_herd_node != null and _sheep_base_cached:
		if st == MythEncounterFSM.STATE_RESOLVED_GLEN:
			_sheep_herd_node.position = _sheep_base_pos + _sheep_resolved_offset
		else:
			_sheep_herd_node.position = _sheep_base_pos

	if _recovery_layer != null:
		_recovery_layer.visible = (st == MythEncounterFSM.STATE_THRESHOLD_RECOVERY or st == MythEncounterFSM.STATE_UNPREPARED_LURE)
		if st == MythEncounterFSM.STATE_UNPREPARED_LURE:
			_recovery_title_label.text = "Pulled Beneath the Dark Water"
			_recovery_body_label.text = "Pitch-black hide drags your boots into the tarn..."
		elif st == MythEncounterFSM.STATE_THRESHOLD_RECOVERY:
			_recovery_title_label.text = "Waking by the Dry Stone Cairn"
			_recovery_body_label.text = "Your cloak is soaked and shivering, but the charcoal sketch stays in your book."


func _update_visual_animation(delta: float) -> void:
	if _kelpie_rig == null:
		return

	var st: StringName = fsm.current_state
	var target_pos: Vector3 = dormant_world_pos
	var bob_amp: float = 0.14
	var visible_rig: bool = true

	match st:
		MythEncounterFSM.STATE_DORMANT_INVESTIGATION:
			target_pos = dormant_world_pos + Vector3(0.0, -0.35, 0.0)
			bob_amp = 0.08
		MythEncounterFSM.STATE_CALLING_RITE:
			target_pos = dormant_world_pos.lerp(lull_approach_world_pos, 0.45) + Vector3(0.0, 0.55, 0.0)
			bob_amp = 0.20
		MythEncounterFSM.STATE_SURGE_WAVE:
			target_pos = dormant_world_pos.lerp(lull_approach_world_pos, 0.72) + Vector3(0.0, fsm.surge_water_y + 0.55, sin(_anim_time * 1.9) * 3.2)
			bob_amp = 0.24
		MythEncounterFSM.STATE_LULL_APPROACH:
			target_pos = lull_approach_world_pos + Vector3(0.0, 0.25, sin(_anim_time * 1.4) * 1.2)
			bob_amp = 0.14
		MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING:
			target_pos = lull_approach_world_pos + Vector3(2.2, 0.75, 0.0)
			bob_amp = 0.22
		MythEncounterFSM.STATE_RESOLVED_GLEN:
			visible_rig = false
		_:
			target_pos = dormant_world_pos

	_kelpie_rig.visible = visible_rig
	if visible_rig:
		var bob: float = sin(_anim_time * 2.4) * bob_amp
		_kelpie_rig.global_position = _kelpie_rig.global_position.lerp(target_pos + Vector3(0.0, bob, 0.0), clampf(delta * 4.5, 0.0, 1.0))
		if _camera_controller != null:
			_camera_controller.update_contest_hazard_focus(_kelpie_rig.global_position)

	if _shockwave_ring != null:
		_shockwave_ring.visible = fsm.is_shockwave_telegraphing
		if fsm.is_shockwave_telegraphing:
			var frac: float = 1.0 - clampf(fsm.shockwave_remaining_sec / MythEncounterFSM.SHOCKWAVE_TELEGRAPH_SEC, 0.0, 1.0)
			var ring_scale: float = lerpf(1.2, 9.5, frac)
			_shockwave_ring.scale = Vector3(ring_scale, 0.35, ring_scale)

	if _recovery_rect != null and _recovery_layer != null and _recovery_layer.visible:
		if st == MythEncounterFSM.STATE_UNPREPARED_LURE:
			var lure_t: float = clampf(fsm.state_elapsed_sec / MythEncounterFSM.UNPREPARED_LURE_DURATION_SEC, 0.0, 1.0)
			_recovery_rect.color = Color(0.03, 0.05, 0.07, lerpf(0.25, 0.94, lure_t))
		elif st == MythEncounterFSM.STATE_THRESHOLD_RECOVERY:
			var rec_t: float = clampf(fsm.state_elapsed_sec / MythEncounterFSM.THRESHOLD_RECOVERY_DURATION_SEC, 0.0, 1.0)
			var fade: float = 0.92 if rec_t < 0.65 else lerpf(0.92, 0.0, (rec_t - 0.65) / 0.35)
			_recovery_rect.color = Color(0.03, 0.05, 0.07, clampf(fade, 0.0, 0.95))


func _build_whitebox_kelpie_rig() -> void:
	_kelpie_rig = Node3D.new()
	_kelpie_rig.name = "KelpieSilhouette"
	add_child(_kelpie_rig)
	_kelpie_rig.global_position = dormant_world_pos

	var kelpie_glb: Node3D = GlbAssetKit.build_calibrated_kelpie()
	if kelpie_glb != null:
		# Face -X (west toward the player on the Two-Tier Basalt Promontory); emerge chest-deep from dark tarn water
		kelpie_glb.rotation_degrees = Vector3(0.0, 90.0, 0.0)
		kelpie_glb.position = Vector3(0.0, -0.95, 0.0)
		_kelpie_rig.add_child(kelpie_glb)
		var meshes: Array[MeshInstance3D] = GlbAssetKit.collect_mesh_instances(kelpie_glb)
		if not meshes.is_empty():
			_kelpie_body_mesh = meshes[0]
	else:
		var pitch_mat: StandardMaterial3D = StandardMaterial3D.new()
		pitch_mat.albedo_color = Color(0.08, 0.11, 0.14, 1.0)
		pitch_mat.roughness = 0.22
		pitch_mat.metallic = 0.15

		_kelpie_body_mesh = MeshInstance3D.new()
		_kelpie_body_mesh.name = "Body"
		var body_cap: CapsuleMesh = CapsuleMesh.new()
		body_cap.radius = 0.62
		body_cap.height = 2.4
		_kelpie_body_mesh.mesh = body_cap
		_kelpie_body_mesh.rotation = Vector3(0.0, 0.0, PI * 0.5)
		_kelpie_body_mesh.position = Vector3(0.0, 1.1, 0.0)
		_kelpie_body_mesh.material_override = pitch_mat
		_kelpie_rig.add_child(_kelpie_body_mesh)

		var neck: MeshInstance3D = MeshInstance3D.new()
		neck.name = "Neck"
		var neck_mesh: CylinderMesh = CylinderMesh.new()
		neck_mesh.top_radius = 0.26
		neck_mesh.bottom_radius = 0.42
		neck_mesh.height = 1.65
		neck.mesh = neck_mesh
		neck.position = Vector3(-0.95, 1.95, 0.0)
		neck.rotation = Vector3(0.0, 0.0, deg_to_rad(22.0))
		neck.material_override = pitch_mat
		_kelpie_rig.add_child(neck)

		var head: MeshInstance3D = MeshInstance3D.new()
		head.name = "Head"
		var head_mesh: BoxMesh = BoxMesh.new()
		head_mesh.size = Vector3(0.95, 0.46, 0.42)
		head.mesh = head_mesh
		head.position = Vector3(-1.45, 2.65, 0.0)
		head.rotation = Vector3(0.0, 0.0, deg_to_rad(-16.0))
		head.material_override = pitch_mat
		_kelpie_rig.add_child(head)

	# Star-glamour crown socket above Kelpie's brow (visible until Rowan-Ash Waxed Cord breaks disguise)
	_glamour_crown = Node3D.new()
	_glamour_crown.name = "GlamourStarCrown"
	_glamour_crown.position = Vector3(-1.30, 2.45, 0.0)
	_kelpie_rig.add_child(_glamour_crown)

	var star_mat: StandardMaterial3D = StandardMaterial3D.new()
	star_mat.albedo_color = Color(0.84, 0.92, 1.0, 1.0)
	star_mat.emission_enabled = true
	star_mat.emission = Color(0.75, 0.88, 1.0, 1.0)
	star_mat.emission_energy_multiplier = 2.4

	for idx: int in range(3):
		var star: MeshInstance3D = MeshInstance3D.new()
		var sm: SphereMesh = SphereMesh.new()
		sm.radius = 0.14
		sm.height = 0.28
		star.mesh = sm
		star.position = Vector3(float(idx - 1) * 0.42, 0.15 * float(idx % 2), 0.0)
		star.material_override = star_mat
		_glamour_crown.add_child(star)

	# Braided waxed cord collar visible around Kelpie's neck once Rowan-Ash Waxed Cord breaks its disguise
	_snare_cord_ring = MeshInstance3D.new()
	_snare_cord_ring.name = "RowanSnareCordRing"
	var cord_torus: TorusMesh = TorusMesh.new()
	cord_torus.inner_radius = 0.34
	cord_torus.outer_radius = 0.50
	_snare_cord_ring.mesh = cord_torus
	_snare_cord_ring.position = Vector3(-0.88, 1.48, 0.0)
	_snare_cord_ring.rotation = Vector3(0.0, 0.0, deg_to_rad(24.0))
	var cord_mat: StandardMaterial3D = StandardMaterial3D.new()
	cord_mat.albedo_color = Color(0.86, 0.56, 0.24, 1.0)
	cord_mat.roughness = 0.55
	cord_mat.emission_enabled = true
	cord_mat.emission = Color(0.95, 0.62, 0.24, 1.0)
	cord_mat.emission_energy_multiplier = 2.2
	_snare_cord_ring.material_override = cord_mat
	_snare_cord_ring.visible = false
	_kelpie_rig.add_child(_snare_cord_ring)

	# Telegraphed 1.15 s Shockwave Backlash ring
	_shockwave_ring = MeshInstance3D.new()
	_shockwave_ring.name = "ShockwaveTelegraphRing"
	var torus: TorusMesh = TorusMesh.new()
	torus.inner_radius = 0.82
	torus.outer_radius = 1.0
	_shockwave_ring.mesh = torus
	_shockwave_ring.position = Vector3(0.0, 0.35, 0.0)
	var shock_mat: StandardMaterial3D = StandardMaterial3D.new()
	shock_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	shock_mat.albedo_color = Color(0.92, 0.44, 0.24, 0.72)
	shock_mat.emission_enabled = true
	shock_mat.emission = Color(0.95, 0.42, 0.18, 1.0)
	shock_mat.emission_energy_multiplier = 2.6
	_shockwave_ring.material_override = shock_mat
	_shockwave_ring.visible = false
	_kelpie_rig.add_child(_shockwave_ring)


func _build_recovery_curtain_ui() -> void:
	_recovery_layer = CanvasLayer.new()
	_recovery_layer.name = "ThresholdRecoveryCurtain"
	_recovery_layer.layer = 35
	_recovery_layer.visible = false
	add_child(_recovery_layer)

	_recovery_rect = ColorRect.new()
	_recovery_rect.set_anchors_preset(Control.PRESET_FULL_RECT)
	_recovery_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_recovery_rect.color = Color(0.03, 0.05, 0.07, 0.85)
	_recovery_layer.add_child(_recovery_rect)

	var center: CenterContainer = CenterContainer.new()
	center.set_anchors_preset(Control.PRESET_FULL_RECT)
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_recovery_layer.add_child(center)

	var vbox: VBoxContainer = VBoxContainer.new()
	vbox.alignment = BoxContainer.ALIGNMENT_CENTER
	vbox.add_theme_constant_override(&"separation", 10)
	center.add_child(vbox)

	_recovery_title_label = Label.new()
	_recovery_title_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_recovery_title_label.add_theme_font_size_override(&"font_size", 24)
	_recovery_title_label.add_theme_color_override(&"font_color", Color(0.90, 0.93, 0.95, 1.0))
	vbox.add_child(_recovery_title_label)

	_recovery_body_label = Label.new()
	_recovery_body_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_recovery_body_label.add_theme_font_size_override(&"font_size", 15)
	_recovery_body_label.add_theme_color_override(&"font_color", Color(0.68, 0.76, 0.82, 1.0))
	vbox.add_child(_recovery_body_label)
