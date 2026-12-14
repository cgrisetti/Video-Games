class_name TerrainTile
extends Node3D

## Minimal M0 single-tile terrain splatmap fallback stub (TECH_DESIGN.md §3.1 & §6).
## M3 swaps this provider behind SurfaceQueryProvider for multi-tile streaming with zero caller changes.

@export var default_surface_id: StringName = &"HEATHER_MOOR"

## Optional rectangular fallback zones for deterministic M0 splatmap sampling without textured heightmaps.
class SplatZone:
	var bounds_xz: Rect2 = Rect2()
	var surface_id: StringName = &"HEATHER_MOOR"


var _zones: Array[SplatZone] = []


func register_zone(bounds_xz: Rect2, surface_id: StringName) -> void:
	var zone: SplatZone = SplatZone.new()
	zone.bounds_xz = bounds_xz
	zone.surface_id = surface_id
	_zones.append(zone)


func clear_zones() -> void:
	_zones.clear()


func sample_terrain_splat(world_pos: Vector3) -> StringName:
	var xz: Vector2 = Vector2(world_pos.x, world_pos.z)
	for zone: SplatZone in _zones:
		if zone.bounds_xz.has_point(xz):
			return zone.surface_id
	return default_surface_id
