class_name GlbContractValidator
extends RefCounted

## Headless .glb / .gltf Asset Import Contract Validator (ADR-005, TECH_DESIGN.md §5, M2_ART_BIBLE.md §3.1).
## Enforces metric grounding (1 unit = 1m, feet/base pivot at y=0), rejects raw Meshy ConcavePolygonShape3D
## trimesh colliders, enforces texture resolution caps, and flags excessive material slots.

const DEFAULT_MIN_EXTENT_M: float = 0.05
const DEFAULT_MAX_EXTENT_M: float = 30.0
const DEFAULT_PIVOT_MIN_Y_M: float = -0.08
const DEFAULT_PIVOT_MAX_Y_M: float = 0.12
const DEFAULT_PROP_MAX_TEX_PX: int = 1024
const DEFAULT_HERO_MAX_TEX_PX: int = 2048
const DEFAULT_PROP_MAX_MATERIALS: int = 2
const DEFAULT_HERO_MAX_MATERIALS: int = 4


class ValidationResult:
	var asset_path: String = ""
	var passed: bool = true
	var errors: Array[String] = []
	var warnings: Array[String] = []
	var mesh_count: int = 0
	var material_count: int = 0
	var max_texture_px: int = 0
	var collider_count: int = 0
	var bounds_size: Vector3 = Vector3.ZERO
	var bounds_min_y: float = 0.0

	func to_dict() -> Dictionary:
		return {
			"asset_path": asset_path,
			"passed": passed,
			"errors": errors.duplicate(),
			"warnings": warnings.duplicate(),
			"mesh_count": mesh_count,
			"material_count": material_count,
			"max_texture_px": max_texture_px,
			"collider_count": collider_count,
			"bounds_size": [snappedf(bounds_size.x, 0.001), snappedf(bounds_size.y, 0.001), snappedf(bounds_size.z, 0.001)],
			"bounds_min_y": snappedf(bounds_min_y, 0.001),
		}


static func validate_scene_root(
	root: Node,
	asset_path: String = "",
	is_hero: bool = false,
	max_tex_override: int = -1,
	max_mat_override: int = -1
) -> ValidationResult:
	var res: ValidationResult = ValidationResult.new()
	res.asset_path = asset_path

	if root == null:
		res.passed = false
		res.errors.append("Root node is null.")
		return res

	var max_tex_limit: int = max_tex_override if max_tex_override > 0 else (
		DEFAULT_HERO_MAX_TEX_PX if is_hero else DEFAULT_PROP_MAX_TEX_PX
	)
	var max_mat_limit: int = max_mat_override if max_mat_override > 0 else (
		DEFAULT_HERO_MAX_MATERIALS if is_hero else DEFAULT_PROP_MAX_MATERIALS
	)

	var seen_materials: Dictionary = {}
	var has_bounds: bool = false
	var combined_aabb: AABB = AABB()

	var stack: Array[Node] = [root]
	var xforms: Array[Transform3D] = [Transform3D.IDENTITY]

	while not stack.is_empty():
		var node: Node = stack.pop_back()
		var parent_xform: Transform3D = xforms.pop_back()
		var local_xform: Transform3D = parent_xform
		if node is Node3D and node != root:
			var n3d: Node3D = node as Node3D
			local_xform = parent_xform * n3d.transform

		if node is MeshInstance3D:
			var mi: MeshInstance3D = node as MeshInstance3D
			if mi.mesh != null:
				res.mesh_count += 1
				var mesh_aabb: AABB = _transform_aabb(local_xform, mi.mesh.get_aabb())
				if not has_bounds:
					combined_aabb = mesh_aabb
					has_bounds = true
				else:
					combined_aabb = combined_aabb.merge(mesh_aabb)

				var surf_count: int = mi.mesh.get_surface_count()
				for s_idx: int in range(surf_count):
					var mat: Material = mi.get_active_material(s_idx)
					if mat == null:
						mat = mi.mesh.surface_get_material(s_idx)
					if mat != null:
						var mat_key: int = mat.get_instance_id()
						if not seen_materials.has(mat_key):
							seen_materials[mat_key] = true
							var mat_max_px: int = _inspect_material_max_tex_px(mat)
							if mat_max_px > res.max_texture_px:
								res.max_texture_px = mat_max_px

		if node is CollisionShape3D:
			res.collider_count += 1
			var cs: CollisionShape3D = node as CollisionShape3D
			if cs.shape is ConcavePolygonShape3D:
				res.errors.append(
					"Forbidden ConcavePolygonShape3D trimesh collider on '%s' (ADR-005: use primitive or low-hull ConvexPolygonShape3D)." % cs.name
				)

		for child: Node in node.get_children():
			stack.append(child)
			xforms.append(local_xform)

	res.material_count = seen_materials.size()

	if res.mesh_count == 0:
		res.errors.append("Asset contains zero MeshInstance3D geometry.")
	else:
		res.bounds_size = combined_aabb.size
		res.bounds_min_y = combined_aabb.position.y

		var max_dim: float = maxf(combined_aabb.size.x, maxf(combined_aabb.size.y, combined_aabb.size.z))
		if max_dim < DEFAULT_MIN_EXTENT_M:
			res.errors.append("Asset extent %.3fm is below minimum metric threshold %.2fm." % [max_dim, DEFAULT_MIN_EXTENT_M])
		elif max_dim > DEFAULT_MAX_EXTENT_M:
			res.errors.append("Asset extent %.2fm exceeds %.1fm metric ceiling (likely cm-to-m export scale error)." % [max_dim, DEFAULT_MAX_EXTENT_M])

		if combined_aabb.position.y < DEFAULT_PIVOT_MIN_Y_M or combined_aabb.position.y > DEFAULT_PIVOT_MAX_Y_M:
			res.errors.append(
				"Pivot not grounded at y=0.0: lowest vertex is y=%.3fm (allowed %.2f..%.2fm)." % [
					combined_aabb.position.y,
					DEFAULT_PIVOT_MIN_Y_M,
					DEFAULT_PIVOT_MAX_Y_M,
				]
			)

	if res.max_texture_px > max_tex_limit:
		res.errors.append(
			"Texture size %dpx exceeds %s cap of %dpx." % [
				res.max_texture_px,
				"hero" if is_hero else "prop",
				max_tex_limit,
			]
		)

	if res.material_count > max_mat_limit:
		res.errors.append(
			"Material slot count %d exceeds %s cap of %d." % [
				res.material_count,
				"hero" if is_hero else "prop",
				max_mat_limit,
			]
		)

	res.passed = res.errors.is_empty()
	return res


static func discover_model_paths(res_dir: String = "res://assets/models") -> Array[String]:
	var found: Array[String] = []
	_walk_dir(res_dir, found)
	found.sort()
	return found


static func validate_model_file(res_path: String, is_hero: bool = false) -> ValidationResult:
	if not ResourceLoader.exists(res_path):
		var missing: ValidationResult = ValidationResult.new()
		missing.asset_path = res_path
		missing.passed = false
		missing.errors.append("Resource does not exist: %s" % res_path)
		return missing

	var loaded: Resource = load(res_path)
	if not (loaded is PackedScene):
		var bad: ValidationResult = ValidationResult.new()
		bad.asset_path = res_path
		bad.passed = false
		bad.errors.append("Asset did not import as PackedScene: %s" % res_path)
		return bad

	var inst: Node = (loaded as PackedScene).instantiate()
	var result: ValidationResult = validate_scene_root(inst, res_path, is_hero)
	inst.free()
	return result


static func is_hero_asset_path(res_path: String) -> bool:
	var lower: String = res_path.to_lower()
	for token: String in ["hero", "wayfarer", "mairi", "kelpie", "croft", "character", "creature"]:
		if lower.contains(token):
			return true
	return false


static func _walk_dir(res_dir: String, out_paths: Array[String]) -> void:
	var da: DirAccess = DirAccess.open(res_dir)
	if da == null:
		return
	da.list_dir_begin()
	var entry: String = da.get_next()
	while not entry.is_empty():
		if not entry.begins_with("."):
			var full: String = res_dir.path_join(entry)
			if da.current_is_dir():
				_walk_dir(full, out_paths)
			else:
				var lower: String = entry.to_lower()
				if lower.ends_with(".glb") or lower.ends_with(".gltf"):
					out_paths.append(full)
		entry = da.get_next()
	da.list_dir_end()


static func _transform_aabb(xform: Transform3D, aabb: AABB) -> AABB:
	var corners: Array[Vector3] = [
		aabb.position,
		aabb.position + Vector3(aabb.size.x, 0.0, 0.0),
		aabb.position + Vector3(0.0, aabb.size.y, 0.0),
		aabb.position + Vector3(0.0, 0.0, aabb.size.z),
		aabb.position + Vector3(aabb.size.x, aabb.size.y, 0.0),
		aabb.position + Vector3(aabb.size.x, 0.0, aabb.size.z),
		aabb.position + Vector3(0.0, aabb.size.y, aabb.size.z),
		aabb.position + aabb.size,
	]
	var first_pt: Vector3 = xform * corners[0]
	var result: AABB = AABB(first_pt, Vector3.ZERO)
	for i: int in range(1, corners.size()):
		result = result.expand(xform * corners[i])
	return result


static func _inspect_material_max_tex_px(mat: Material) -> int:
	var max_px: int = 0
	if mat is BaseMaterial3D:
		var bm: BaseMaterial3D = mat as BaseMaterial3D
		var textures: Array[Texture2D] = [
			bm.albedo_texture,
			bm.normal_texture,
			bm.roughness_texture,
			bm.metallic_texture,
			bm.ao_texture,
			bm.emission_texture,
			bm.heightmap_texture,
		]
		for tex: Texture2D in textures:
			if tex != null:
				max_px = maxi(max_px, maxi(tex.get_width(), tex.get_height()))
	elif mat is ShaderMaterial:
		var sm: ShaderMaterial = mat as ShaderMaterial
		if sm.shader != null:
			for info: Dictionary in sm.get_property_list():
				var prop_name_v: Variant = info.get("name", "")
				var prop_name: String = prop_name_v if prop_name_v is String else ""
				if prop_name.begins_with("shader_parameter/"):
					var val: Variant = sm.get(prop_name)
					if val is Texture2D:
						var t2d: Texture2D = val
						max_px = maxi(max_px, maxi(t2d.get_width(), t2d.get_height()))
	return max_px
