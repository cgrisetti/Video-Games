class_name DomainCell
extends Node3D

## Self-contained M0–M2 DomainCell guardrail (ADR-014, TECH_DESIGN.md §6).
## Owns local terrain tile, dynamic surge water height/velocity, visual surge sync, and dry cairn spawn.

signal surge_water_height_changed(new_height: float)

@export var domain_id: StringName = &"m0_greybox_hill"
@export var surge_water_height: float = -1.5
@export var surge_dry_height: float = -1.5
@export var surge_flood_height: float = 0.95
@export var surge_velocity: Vector3 = Vector3(0.0, 0.0, 1.8)
@export var lethal_tarn_depth: float = 0.55
@export var terrain_tile_path: NodePath = NodePath("")
@export var dry_cairn_spawn_path: NodePath = NodePath("")
@export var surge_water_mesh_path: NodePath = NodePath("")
@export var floodable_ledge_mesh_path: NodePath = NodePath("")
@export var floodable_ledge_top_y: float = 0.80

## XZ region where dynamic surge water applies (bog basin + mire + floodable ledge)
@export var surge_zone_xz: Rect2 = Rect2(-18.0, 15.5, 36.0, 22.0)

var terrain_tile: TerrainTile = null
var is_surge_flooded: bool = false
var last_synced_surge_shader_height: float = -1.5

var _surge_target_height: float = -1.5
var _dry_ledge_color: Color = Color(0.81, 0.83, 0.75, 1.0)
var _wet_ledge_color: Color = Color(0.24, 0.27, 0.30, 1.0)


func _ready() -> void:
	_surge_target_height = surge_water_height
	if not terrain_tile_path.is_empty():
		var node: Node = get_node_or_null(terrain_tile_path)
		if node is TerrainTile:
			terrain_tile = node as TerrainTile
	if terrain_tile == null:
		for child: Node in get_children():
			if child is TerrainTile:
				terrain_tile = child as TerrainTile
				break
	_sync_surge_visuals()


func _process(delta: float) -> void:
	if not is_equal_approx(surge_water_height, _surge_target_height):
		var speed: float = 1.4 * WorldState.difficulty_config.surge_speed_mult
		surge_water_height = move_toward(surge_water_height, _surge_target_height, speed * delta)
		_sync_surge_visuals()
		surge_water_height_changed.emit(surge_water_height)


func toggle_surge_water() -> bool:
	is_surge_flooded = not is_surge_flooded
	_surge_target_height = surge_flood_height if is_surge_flooded else surge_dry_height
	return is_surge_flooded


func set_surge_water_height_immediate(height: float) -> void:
	surge_water_height = height
	_surge_target_height = height
	is_surge_flooded = height > (surge_dry_height + 0.1)
	_sync_surge_visuals()
	surge_water_height_changed.emit(surge_water_height)


func get_water_height_at(world_pos: Vector3) -> float:
	if surge_zone_xz.has_point(Vector2(world_pos.x, world_pos.z)):
		return surge_water_height
	return -1000.0


func get_surge_velocity_at(world_pos: Vector3) -> Vector3:
	if surge_zone_xz.has_point(Vector2(world_pos.x, world_pos.z)) and surge_water_height > surge_dry_height + 0.1:
		return surge_velocity
	return Vector3.ZERO


func get_dry_cairn_spawn_position() -> Vector3:
	if not dry_cairn_spawn_path.is_empty():
		var marker: Node = get_node_or_null(dry_cairn_spawn_path)
		if marker is Node3D:
			return (marker as Node3D).global_position
	return Vector3(0.0, 0.05, 0.0)


func _sync_surge_visuals() -> void:
	last_synced_surge_shader_height = surge_water_height
	RenderingServer.global_shader_parameter_set(&"surge_water_height", surge_water_height)

	if not surge_water_mesh_path.is_empty():
		var water_node: Node = get_node_or_null(surge_water_mesh_path)
		if water_node is Node3D:
			var water_3d: Node3D = water_node as Node3D
			var pos: Vector3 = water_3d.position
			pos.y = surge_water_height
			water_3d.position = pos

	if not floodable_ledge_mesh_path.is_empty():
		var ledge_node: Node = get_node_or_null(floodable_ledge_mesh_path)
		if ledge_node is MeshInstance3D:
			var mesh_inst: MeshInstance3D = ledge_node as MeshInstance3D
			var mat: Material = mesh_inst.get_active_material(0)
			if mat is StandardMaterial3D:
				var std_mat: StandardMaterial3D = mat as StandardMaterial3D
				var is_wet: bool = floodable_ledge_top_y <= surge_water_height - 0.05
				std_mat.albedo_color = _wet_ledge_color if is_wet else _dry_ledge_color
				std_mat.roughness = 0.18 if is_wet else 0.78
