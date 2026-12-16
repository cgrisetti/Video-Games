class_name SurfaceQueryProvider
extends Node

## Authoritative single-source-of-truth surface resolver (ADR-007, TECH_DESIGN.md §3.1).
## Precedence:
##   1. Dynamic surge_water_height override (submerged -> non-mantleable; >= 0.55m -> LETHAL_BOG_TARN, else SURGE_FLOODED)
##   2. Mesh-first collider tag on SURFACE_MESH layer (layer 2, bitmask 2)
##   3. TerrainTile splatmap fallback

const SURFACE_MESH_LAYER_MASK: int = 2
const CLIMBABLE_LEDGE_LAYER_MASK: int = 8
const SUBMERGE_MARGIN_M: float = 0.05

const SURFACE_RESOURCE_PATHS: Array[String] = [
	"res://data/surfaces/dry_basalt.tres",
	"res://data/surfaces/heather_moor.tres",
	"res://data/surfaces/pine_needle_duff.tres",
	"res://data/surfaces/sheep_trail.tres",
	"res://data/surfaces/wet_peat.tres",
	"res://data/surfaces/loose_scree.tres",
	"res://data/surfaces/mire_margin.tres",
	"res://data/surfaces/surge_flooded.tres",
	"res://data/surfaces/lethal_bog_tarn.tres",
]

@export var domain_cell_path: NodePath = NodePath("")

var domain_cell: DomainCell = null
var _profiles: Dictionary[StringName, SurfaceProfile] = {}


func _ready() -> void:
	load_surface_profiles()
	if not domain_cell_path.is_empty():
		var node: Node = get_node_or_null(domain_cell_path)
		if node is DomainCell:
			domain_cell = node as DomainCell
	if domain_cell == null and get_parent() is DomainCell:
		domain_cell = get_parent() as DomainCell


func load_surface_profiles() -> void:
	_profiles.clear()
	for path: String in SURFACE_RESOURCE_PATHS:
		if not ResourceLoader.exists(path):
			continue
		var res: Resource = load(path)
		if res is SurfaceProfile:
			var profile: SurfaceProfile = res as SurfaceProfile
			_profiles[profile.surface_id] = profile


func get_profile(surface_id: StringName) -> SurfaceProfile:
	if _profiles.is_empty():
		load_surface_profiles()
	if _profiles.has(surface_id):
		return _profiles[surface_id]
	if _profiles.has(&"DRY_BASALT"):
		return _profiles[&"DRY_BASALT"]
	return SurfaceProfile.new()


## Pure deterministic 3-tier resolver (used directly by both live queries and headless GUT tests).
func resolve_surface_state(
	world_pos: Vector3,
	water_height: float,
	lethal_tarn_depth: float,
	surge_vel: Vector3,
	has_mesh_hit: bool,
	mesh_surface_id: StringName,
	mesh_normal: Vector3,
	mesh_is_climbable_ledge: bool,
	terrain_fallback_id: StringName
) -> SurfaceQueryResult:
	var result: SurfaceQueryResult = SurfaceQueryResult.new()
	var resolved_normal: Vector3 = mesh_normal.normalized() if has_mesh_hit and mesh_normal.length_squared() > 0.0001 else Vector3.UP
	result.normal = resolved_normal
	result.slope_deg = rad_to_deg(resolved_normal.angle_to(Vector3.UP))

	# Tier 1: Dynamic Surge Water Height Override (Highest Priority)
	if world_pos.y <= water_height - SUBMERGE_MARGIN_M:
		result.is_submerged = true
		result.is_mantleable = false
		var water_depth: float = water_height - world_pos.y
		if water_depth >= lethal_tarn_depth:
			result.surface_id = &"LETHAL_BOG_TARN"
			result.surge_velocity = Vector3.ZERO
		else:
			result.surface_id = &"SURGE_FLOODED"
			result.surge_velocity = surge_vel
		result.profile = get_profile(result.surface_id)
		return result

	# Tier 2: Mesh-First Tagged Static Collider
	if has_mesh_hit and mesh_surface_id != &"":
		result.surface_id = mesh_surface_id
		result.profile = get_profile(mesh_surface_id)
		result.is_submerged = false
		result.is_mantleable = mesh_is_climbable_ledge
		result.surge_velocity = Vector3.ZERO
		return result

	# Tier 3: TerrainTile Splatmap Fallback
	var fallback_id: StringName = terrain_fallback_id if terrain_fallback_id != &"" else &"HEATHER_MOOR"
	result.surface_id = fallback_id
	result.profile = get_profile(fallback_id)
	result.is_submerged = false
	result.is_mantleable = false
	result.surge_velocity = Vector3.ZERO
	return result


func query_foot_surface(world_pos: Vector3, exclude: Array[RID] = []) -> SurfaceQueryResult:
	var water_height: float = -1000.0
	var lethal_depth: float = 0.55
	var surge_vel: Vector3 = Vector3.ZERO
	var fallback_id: StringName = &"HEATHER_MOOR"

	if domain_cell != null:
		water_height = domain_cell.get_water_height_at(world_pos)
		lethal_depth = domain_cell.lethal_tarn_depth
		surge_vel = domain_cell.get_surge_velocity_at(world_pos)
		if domain_cell.terrain_tile != null:
			fallback_id = domain_cell.terrain_tile.sample_terrain_splat(world_pos)

	var has_mesh_hit: bool = false
	var mesh_surface_id: StringName = &""
	var mesh_normal: Vector3 = Vector3.UP
	var mesh_is_climbable: bool = false

	var space_state: PhysicsDirectSpaceState3D = _get_space_state()
	if space_state != null:
		var query: PhysicsRayQueryParameters3D = PhysicsRayQueryParameters3D.create(
			world_pos + Vector3.UP * 0.45,
			world_pos + Vector3.DOWN * 0.85,
			SURFACE_MESH_LAYER_MASK,
			exclude
		)
		var hit: Dictionary = space_state.intersect_ray(query)
		if not hit.is_empty():
			var collider_obj: Object = _dict_obj(hit, "collider")
			mesh_normal = _dict_vec3(hit, "normal", Vector3.UP)
			mesh_surface_id = _extract_surface_id(collider_obj)
			mesh_is_climbable = _is_collider_climbable_ledge(collider_obj)
			has_mesh_hit = mesh_surface_id != &""

	return resolve_surface_state(
		world_pos,
		water_height,
		lethal_depth,
		surge_vel,
		has_mesh_hit,
		mesh_surface_id,
		mesh_normal,
		mesh_is_climbable,
		fallback_id
	)


func query_ledge_surface(ledge_top_pos: Vector3, collider: Object, ledge_normal: Vector3 = Vector3.UP) -> SurfaceQueryResult:
	var water_height: float = -1000.0
	var lethal_depth: float = 0.55
	var surge_vel: Vector3 = Vector3.ZERO
	var fallback_id: StringName = &"DRY_BASALT"

	if domain_cell != null:
		water_height = domain_cell.get_water_height_at(ledge_top_pos)
		lethal_depth = domain_cell.lethal_tarn_depth
		surge_vel = domain_cell.get_surge_velocity_at(ledge_top_pos)
		if domain_cell.terrain_tile != null:
			fallback_id = domain_cell.terrain_tile.sample_terrain_splat(ledge_top_pos)

	var mesh_surface_id: StringName = _extract_surface_id(collider)
	var has_mesh_hit: bool = collider != null and mesh_surface_id != &""
	var is_climbable: bool = _is_collider_climbable_ledge(collider)

	return resolve_surface_state(
		ledge_top_pos,
		water_height,
		lethal_depth,
		surge_vel,
		has_mesh_hit,
		mesh_surface_id,
		ledge_normal,
		is_climbable,
		fallback_id
	)


func _get_space_state() -> PhysicsDirectSpaceState3D:
	if domain_cell != null and domain_cell.is_inside_tree():
		var world: World3D = domain_cell.get_world_3d()
		if world != null:
			return world.direct_space_state
	if is_inside_tree():
		var viewport: Viewport = get_viewport()
		if viewport != null and viewport.world_3d != null:
			return viewport.world_3d.direct_space_state
	return null


func _extract_surface_id(collider: Object) -> StringName:
	if collider == null:
		return &""
	if collider.has_meta(&"surface_id"):
		var raw: Variant = collider.get_meta(&"surface_id")
		if raw is StringName:
			return raw
		if raw is String:
			var s: String = raw
			return StringName(s)
	return &""


func _dict_obj(dict: Dictionary, key: String) -> Object:
	if dict.has(key):
		var o: Variant = dict[key]
		if o is Object:
			return o
	return null


func _dict_vec3(dict: Dictionary, key: String, fallback: Vector3) -> Vector3:
	if dict.has(key):
		var v: Variant = dict[key]
		if v is Vector3:
			return v
	return fallback


func _is_collider_climbable_ledge(collider: Object) -> bool:
	if collider == null:
		return false
	if collider is CollisionObject3D:
		var col_obj: CollisionObject3D = collider as CollisionObject3D
		return (col_obj.collision_layer & CLIMBABLE_LEDGE_LAYER_MASK) != 0
	return false
