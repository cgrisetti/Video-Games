class_name ClueAnchor
extends Node3D

## World-space environmental observation target for 2-Beat Listening Gaze (ADR-008, SPEC.md §4.3).
## Strictly zero glowing outlines or HUD reticles; optional 3D spatial sound emitter on SpatialWorld bus.

@export var clue_id: StringName = &""
@export var display_note: String = ""
@export var max_gaze_distance_m: float = 24.0
@export var spatial_cue_id: StringName = &"spatial_clue_hum"
@export var base_volume_db: float = -16.0
@export var max_audio_distance_m: float = 28.0
@export var is_obscured: bool = false
@export var hide_when_submerged: bool = true
@export var observation_height_m: float = 0.15

var spatial_player: AudioStreamPlayer3D = null
var current_cone_boost_db: float = 0.0


func _ready() -> void:
	add_to_group(&"clue_anchors")
	_setup_spatial_player()


func _setup_spatial_player() -> void:
	var existing: Node = get_node_or_null("SpatialEmitter")
	if existing is AudioStreamPlayer3D:
		spatial_player = existing as AudioStreamPlayer3D
	else:
		spatial_player = AudioStreamPlayer3D.new()
		spatial_player.name = "SpatialEmitter"
		add_child(spatial_player)

	spatial_player.bus = &"SpatialWorld"
	spatial_player.volume_db = base_volume_db
	spatial_player.max_distance = max_audio_distance_m
	spatial_player.unit_size = 6.0

	var director: M0AudioDirector = _find_audio_director()
	if director != null and spatial_cue_id != &"":
		var stream: AudioStream = director.get_cue_stream(spatial_cue_id)
		if stream != null:
			spatial_player.stream = stream
			if not DisplayServer.get_name().contains("headless"):
				spatial_player.play()


func set_obscured(obscured: bool) -> void:
	is_obscured = obscured


func is_observable(domain_cell: DomainCell = null) -> bool:
	if is_obscured:
		return false
	if is_inside_tree() and not is_visible_in_tree():
		return false
	if hide_when_submerged and domain_cell != null:
		var water_y: float = domain_cell.get_water_height_at(global_position)
		if (global_position.y + observation_height_m) <= water_y - SurfaceQueryProvider.SUBMERGE_MARGIN_M:
			return false
	return true


func set_cone_boost_db(boost_db: float) -> void:
	current_cone_boost_db = boost_db
	if spatial_player != null:
		spatial_player.volume_db = base_volume_db + current_cone_boost_db


func _find_audio_director() -> M0AudioDirector:
	var tree: SceneTree = get_tree()
	if tree == null or tree.current_scene == null:
		return null
	var node: Node = tree.current_scene.get_node_or_null("M0AudioDirector")
	if node is M0AudioDirector:
		return node as M0AudioDirector
	return null
