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
var _terrain3d: Terrain3D = null
var _slot_to_surface: Dictionary[int, StringName] = {}


func register_zone(bounds_xz: Rect2, surface_id: StringName) -> void:
	var zone: SplatZone = SplatZone.new()
	zone.bounds_xz = bounds_xz
	zone.surface_id = surface_id
	_zones.append(zone)


func clear_zones() -> void:
	_zones.clear()


func bind_terrain3d(terrain: Terrain3D, slot_to_surface: Dictionary) -> void:
	_terrain3d = terrain
	_slot_to_surface.clear()
	for raw_key: Variant in slot_to_surface.keys():
		if raw_key is int:
			var slot_idx: int = raw_key
			var raw_val: Variant = slot_to_surface[raw_key]
			if raw_val is StringName:
				var sid: StringName = raw_val
				_slot_to_surface[slot_idx] = sid
			elif raw_val is String:
				var sid_str: String = raw_val
				_slot_to_surface[slot_idx] = StringName(sid_str)


func clear_terrain3d() -> void:
	_terrain3d = null
	_slot_to_surface.clear()


func sample_terrain_splat(world_pos: Vector3) -> StringName:
	var xz: Vector2 = Vector2(world_pos.x, world_pos.z)
	for zone: SplatZone in _zones:
		if zone.bounds_xz.has_point(xz):
			return zone.surface_id

	if _terrain3d != null and is_instance_valid(_terrain3d) and not _slot_to_surface.is_empty():
		var t_data: Terrain3DData = _terrain3d.data
		if t_data != null:
			var tex_info: Vector3 = t_data.get_texture_id(world_pos)
			if not is_nan(tex_info.x) and not is_inf(tex_info.x):
				var chosen_slot: int = int(roundf(tex_info.x))
				if tex_info.z >= 0.5 and not is_nan(tex_info.y) and not is_inf(tex_info.y):
					chosen_slot = int(roundf(tex_info.y))
				if _slot_to_surface.has(chosen_slot):
					return _slot_to_surface[chosen_slot]

	return default_surface_id
