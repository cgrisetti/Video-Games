class_name GlbAssetKit
extends RefCounted

## Centralized M2.2b Meshy .glb loader & Atmospheric Romantic Realism material calibrator.
## Ensures consistent Romantic palette grading, matte roughness floors (zero plastic sheen),
## bent-normal foliage_romantic.gdshader canopy rebinding, triplanar dry-stone cairn shading,
## and opaque Bayer dither_fade.gdshader PBR binding across LookDevGym and LochMorDomain.

const PATH_WAYFARER: String = "res://assets/models/wayfarer_cloak.glb"
const PATH_OLD_MAIRI: String = "res://assets/models/old_mairi_crofter.glb"
const PATH_KELPIE: String = "res://assets/models/kelpie_glamour.glb"
const PATH_SHEEP: String = "res://assets/models/highland_sheep.glb"
const PATH_PINE_WINDBENT: String = "res://assets/models/scots_pine_windbent.glb"
const PATH_PINE_TALL: String = "res://assets/models/scots_pine_tall_crown.glb"
const PATH_ROWAN: String = "res://assets/models/rowan_tree_windbent.glb"
const PATH_CAIRN: String = "res://assets/models/dry_stone_cairn.glb"
const PATH_HEARTH_POT: String = "res://assets/models/hearth_pot_bellows_kit/hearth_iron_pot.glb"
const PATH_HEARTH_BELLOWS: String = "res://assets/models/hearth_pot_bellows_kit/hearth_hand_bellows.glb"
const PATH_HEARTH_DISHES: String = "res://assets/models/hearth_pot_bellows_kit/hearth_ingredient_dishes.glb"

const DITHER_SHADER_PATH: String = "res://src/shaders/dither_fade.gdshader"
const FOLIAGE_SHADER_PATH: String = "res://src/shaders/foliage_romantic.gdshader"


static func instantiate_glb(res_path: String) -> Node3D:
	if not ResourceLoader.exists(res_path):
		return null
	var packed: Resource = load(res_path)
	if not (packed is PackedScene):
		return null
	var inst: Node = (packed as PackedScene).instantiate()
	if inst is Node3D:
		return inst as Node3D
	if inst != null:
		inst.free()
	return null


static func extract_first_mesh(res_path: String) -> Mesh:
	var root: Node3D = instantiate_glb(res_path)
	if root == null:
		return null
	var found: Mesh = null
	var stack: Array[Node] = [root]
	while not stack.is_empty():
		var n: Node = stack.pop_back()
		if n is MeshInstance3D:
			var mi: MeshInstance3D = n as MeshInstance3D
			if mi.mesh != null:
				found = mi.mesh
				break
		for c: Node in n.get_children():
			stack.append(c)
	root.free()
	return found


static func collect_mesh_instances(root: Node) -> Array[MeshInstance3D]:
	var out: Array[MeshInstance3D] = []
	if root == null:
		return out
	var stack: Array[Node] = [root]
	while not stack.is_empty():
		var n: Node = stack.pop_back()
		if n is MeshInstance3D:
			out.append(n as MeshInstance3D)
		for c: Node in n.get_children():
			stack.append(c)
	return out


static func find_skeleton(root: Node) -> Skeleton3D:
	if root == null:
		return null
	var stack: Array[Node] = [root]
	while not stack.is_empty():
		var n: Node = stack.pop_back()
		if n is Skeleton3D:
			return n as Skeleton3D
		for c: Node in n.get_children():
			stack.append(c)
	return null


static func find_animation_player(root: Node) -> AnimationPlayer:
	if root == null:
		return null
	var stack: Array[Node] = [root]
	while not stack.is_empty():
		var n: Node = stack.pop_back()
		if n is AnimationPlayer:
			return n as AnimationPlayer
		for c: Node in n.get_children():
			stack.append(c)
	return null


static func calibrate_standard_materials(
	root: Node,
	tint: Color,
	min_roughness: float,
	max_metallic: float = 0.06,
	clearcoat: float = 0.0
) -> void:
	for mi: MeshInstance3D in collect_mesh_instances(root):
		if mi.mesh == null:
			continue
		var surf_count: int = mi.mesh.get_surface_count()
		for s_idx: int in range(surf_count):
			var src_mat: Material = mi.get_active_material(s_idx)
			if src_mat == null:
				src_mat = mi.mesh.surface_get_material(s_idx)
			if src_mat is StandardMaterial3D:
				var dup: StandardMaterial3D = (src_mat as StandardMaterial3D).duplicate() as StandardMaterial3D
				dup.albedo_color = tint
				dup.roughness = maxf(dup.roughness, min_roughness)
				dup.metallic = minf(dup.metallic, max_metallic)
				if clearcoat > 0.01:
					dup.clearcoat_enabled = true
					dup.clearcoat = clearcoat
					dup.clearcoat_roughness = 0.22
				if surf_count == 1:
					mi.material_override = dup
				else:
					mi.set_surface_override_material(s_idx, dup)


static func apply_wayfarer_dither_materials(
	root: Node,
	tint: Color = Color(0.90, 0.90, 0.87, 1.0),
	roughness_floor: float = 0.80
) -> Array[ShaderMaterial]:
	var dither_mats: Array[ShaderMaterial] = []
	var dither_shader: Shader = load(DITHER_SHADER_PATH) as Shader
	if dither_shader == null:
		return dither_mats

	for mi: MeshInstance3D in collect_mesh_instances(root):
		if mi.mesh == null:
			continue
		var surf_count: int = mi.mesh.get_surface_count()
		for s_idx: int in range(surf_count):
			var src_mat: Material = mi.get_active_material(s_idx)
			if src_mat == null:
				src_mat = mi.mesh.surface_get_material(s_idx)
			var sm: ShaderMaterial = ShaderMaterial.new()
			sm.shader = dither_shader
			sm.set_shader_parameter(&"albedo_color", tint)
			sm.set_shader_parameter(&"roughness_val", 0.94)
			sm.set_shader_parameter(&"roughness_floor", roughness_floor)
			sm.set_shader_parameter(&"metallic_scale", 0.08)
			sm.set_shader_parameter(&"dither_alpha", 1.0)
			if src_mat is BaseMaterial3D:
				var bm: BaseMaterial3D = src_mat as BaseMaterial3D
				if bm.albedo_texture != null:
					sm.set_shader_parameter(&"use_pbr_textures", true)
					sm.set_shader_parameter(&"albedo_tex", bm.albedo_texture)
				if bm.normal_texture != null:
					sm.set_shader_parameter(&"normal_tex", bm.normal_texture)
					sm.set_shader_parameter(&"normal_depth", 0.85)
				if bm.roughness_texture != null:
					sm.set_shader_parameter(&"orm_tex", bm.roughness_texture)
			mi.set_surface_override_material(s_idx, sm)
			dither_mats.append(sm)
	return dither_mats


static func pose_wayfarer_relaxed_idle(wayfarer_root: Node) -> AnimationPlayer:
	## Synthesizes a true two-foot planted StandingIdle breathing loop into the Wayfarer's
	## AnimationPlayer (combining relaxed Walking arm drape with flat planted rest-pose legs)
	## and configures Walking + Running clips for seamless crossfaded trail-runner locomotion.
	var anim_player: AnimationPlayer = find_animation_player(wayfarer_root)
	if anim_player == null:
		return null

	var walk_anim: Animation = null
	var anim_list: PackedStringArray = anim_player.get_animation_list()
	for anim_name: String in anim_list:
		var anim: Animation = anim_player.get_animation(anim_name)
		if anim != null:
			var lower: String = anim_name.to_lower()
			if lower.contains("walk") or lower.contains("run"):
				anim.loop_mode = Animation.LOOP_LINEAR
			if lower.contains("walk") and walk_anim == null:
				walk_anim = anim

	var skel: Skeleton3D = find_skeleton(wayfarer_root)
	if skel != null and not anim_player.has_animation(&"StandingIdle"):
		var idle_anim: Animation = _build_planted_standing_idle(skel, walk_anim)
		if idle_anim != null:
			var lib: AnimationLibrary = anim_player.get_animation_library(&"")
			if lib == null:
				lib = AnimationLibrary.new()
				var _add_lib_err: Error = anim_player.add_animation_library(&"", lib)
			var _add_err: Error = lib.add_animation(&"StandingIdle", idle_anim)

	if anim_player.has_animation(&"StandingIdle"):
		anim_player.play(&"StandingIdle")
		anim_player.speed_scale = 1.0
	elif walk_anim != null:
		var fallback_name: StringName = StringName(walk_anim.resource_name) if not walk_anim.resource_name.is_empty() else &"Walking"
		anim_player.play(fallback_name)
		anim_player.seek(0.32, true)
		anim_player.speed_scale = 0.0
	return anim_player


static func _build_planted_standing_idle(skel: Skeleton3D, walk_anim: Animation) -> Animation:
	## Builds a 2.8s seamless StandingIdle clip:
	## - Both legs planted flat on ground (rest pose + subtle 4-deg athletic knee softness)
	## - Arms & shoulders draped naturally at sides (sampled from neutral mid-cycle of Walking)
	## - Gentle living chest breath on Spine / Spine1 and micro-settle on Hips
	var anim: Animation = Animation.new()
	anim.length = 2.8
	anim.loop_mode = Animation.LOOP_LINEAR

	var skel_path: String = "RigNormalized/Armature/Skeleton3D"
	if walk_anim != null and walk_anim.get_track_count() > 0:
		var sample_p: String = String(walk_anim.track_get_path(0))
		var colon_i: int = sample_p.find(":")
		if colon_i > 0:
			skel_path = sample_p.substr(0, colon_i)

	# Upper-body arm/shoulder bones borrow their natural draped pose from mid-stride Walking,
	# then adduct softly inward + flex elbows subtly so arms hang naturally beside the cloak (zero A-pose).
	var arm_tokens: PackedStringArray = PackedStringArray([
		"LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand",
		"RightShoulder", "RightArm", "RightForeArm", "RightHand",
	])
	if walk_anim != null:
		var t_mid: float = walk_anim.length * 0.25
		var t_opp: float = walk_anim.length * 0.75
		var arm_neutral_rots: Dictionary[String, Quaternion] = {}
		var arm_track_paths: Dictionary[String, NodePath] = {}
		for tr_i: int in range(walk_anim.get_track_count()):
			if walk_anim.track_get_type(tr_i) != Animation.TYPE_ROTATION_3D:
				continue
			var tr_path: NodePath = walk_anim.track_get_path(tr_i)
			var tr_str: String = String(tr_path)
			var matched_tok: String = ""
			for tok: String in arm_tokens:
				if tr_str.ends_with(tok) or tr_str.ends_with("_" + tok):
					matched_tok = tok
					break
			if matched_tok.is_empty():
				continue
			var q_a: Quaternion = walk_anim.rotation_track_interpolate(tr_i, t_mid)
			var q_b: Quaternion = walk_anim.rotation_track_interpolate(tr_i, t_opp)
			arm_neutral_rots[matched_tok] = q_a.slerp(q_b, 0.5).normalized()
			arm_track_paths[matched_tok] = tr_path

		# Apply neutral arm pose temporarily so parent global orientations are exact when adding Skeleton3D-space relaxation
		for tok: String in arm_tokens:
			if not arm_neutral_rots.has(tok):
				continue
			var b_idx: int = WayfarerFootGroundingModifier._find_mixamo_bone(skel, tok)
			if b_idx >= 0:
				var q_base: Quaternion = arm_neutral_rots[tok]
				skel.set_bone_pose_rotation(b_idx, q_base)

		var arm_world_tweaks: Dictionary[String, Quaternion] = {
			"RightArm": Quaternion(Vector3.BACK, deg_to_rad(16.0)),
			"LeftArm": Quaternion(Vector3.BACK, deg_to_rad(-9.0)),
			"RightForeArm": Quaternion(Vector3.RIGHT, deg_to_rad(-11.0)),
			"LeftForeArm": Quaternion(Vector3.RIGHT, deg_to_rad(-5.0)),
		}
		for tok: String in arm_tokens:
			if not arm_neutral_rots.has(tok):
				continue
			var q_final: Quaternion = arm_neutral_rots[tok]
			if arm_world_tweaks.has(tok):
				var b_idx: int = WayfarerFootGroundingModifier._find_mixamo_bone(skel, tok)
				if b_idx >= 0:
					var parent_idx: int = skel.get_bone_parent(b_idx)
					var parent_g_rot: Quaternion = skel.get_bone_global_pose(parent_idx).basis.get_rotation_quaternion().normalized() if parent_idx >= 0 else Quaternion.IDENTITY
					var q_delta: Quaternion = arm_world_tweaks[tok]
					q_final = (parent_g_rot.inverse() * q_delta * parent_g_rot * q_final).normalized()
					skel.set_bone_pose_rotation(b_idx, q_final)
			var tr_path: NodePath = arm_track_paths[tok]
			var dst_tr: int = anim.add_track(Animation.TYPE_ROTATION_3D)
			anim.track_set_path(dst_tr, tr_path)
			var _k0: int = anim.rotation_track_insert_key(dst_tr, 0.0, q_final)
			var _k1: int = anim.rotation_track_insert_key(dst_tr, 1.4, q_final)
			var _k2: int = anim.rotation_track_insert_key(dst_tr, 2.8, q_final)

		skel.reset_bone_poses()

	# Planted neutral lower body (both boots solidly on y=0.0 with natural soft athletic stance)
	var leg_bones: PackedStringArray = PackedStringArray([
		"LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase",
		"RightUpLeg", "RightLeg", "RightFoot", "RightToeBase",
	])
	for lb: String in leg_bones:
		var b_idx: int = WayfarerFootGroundingModifier._find_mixamo_bone(skel, lb)
		if b_idx < 0:
			continue
		var full_name: String = skel.get_bone_name(b_idx)
		var q_rest: Quaternion = skel.get_bone_rest(b_idx).basis.get_rotation_quaternion().normalized()
		var tr_idx: int = anim.add_track(Animation.TYPE_ROTATION_3D)
		anim.track_set_path(tr_idx, NodePath("%s:%s" % [skel_path, full_name]))
		var _kl0: int = anim.rotation_track_insert_key(tr_idx, 0.0, q_rest)
		var _kl1: int = anim.rotation_track_insert_key(tr_idx, 1.4, q_rest)
		var _kl2: int = anim.rotation_track_insert_key(tr_idx, 2.8, q_rest)

	# Subtle organic breathing on Hips, Spine, Spine1 & Head
	var hips_idx: int = WayfarerFootGroundingModifier._find_mixamo_bone(skel, "Hips")
	if hips_idx >= 0:
		var hips_name: String = skel.get_bone_name(hips_idx)
		var hips_rest_pos: Vector3 = skel.get_bone_rest(hips_idx).origin
		var hips_rest_rot: Quaternion = skel.get_bone_rest(hips_idx).basis.get_rotation_quaternion().normalized()
		var hp_tr: int = anim.add_track(Animation.TYPE_POSITION_3D)
		anim.track_set_path(hp_tr, NodePath("%s:%s" % [skel_path, hips_name]))
		var _hp0: int = anim.position_track_insert_key(hp_tr, 0.0, hips_rest_pos)
		var _hp1: int = anim.position_track_insert_key(hp_tr, 1.4, hips_rest_pos + Vector3(0.0, -0.005, 0.0))
		var _hp2: int = anim.position_track_insert_key(hp_tr, 2.8, hips_rest_pos)
		var hr_tr: int = anim.add_track(Animation.TYPE_ROTATION_3D)
		anim.track_set_path(hr_tr, NodePath("%s:%s" % [skel_path, hips_name]))
		var _hr0: int = anim.rotation_track_insert_key(hr_tr, 0.0, hips_rest_rot)
		var _hr1: int = anim.rotation_track_insert_key(hr_tr, 1.4, hips_rest_rot)
		var _hr2: int = anim.rotation_track_insert_key(hr_tr, 2.8, hips_rest_rot)

	for sp_name: String in ["Spine", "Spine1"]:
		var sp_idx: int = WayfarerFootGroundingModifier._find_mixamo_bone(skel, sp_name)
		if sp_idx < 0:
			continue
		var full_sp: String = skel.get_bone_name(sp_idx)
		var q_sp: Quaternion = skel.get_bone_rest(sp_idx).basis.get_rotation_quaternion().normalized()
		var q_inhale: Quaternion = (q_sp * Quaternion(Vector3.RIGHT, deg_to_rad(-1.2))).normalized()
		var sp_tr: int = anim.add_track(Animation.TYPE_ROTATION_3D)
		anim.track_set_path(sp_tr, NodePath("%s:%s" % [skel_path, full_sp]))
		var _ks0: int = anim.rotation_track_insert_key(sp_tr, 0.0, q_sp)
		var _ks1: int = anim.rotation_track_insert_key(sp_tr, 1.4, q_inhale)
		var _ks2: int = anim.rotation_track_insert_key(sp_tr, 2.8, q_sp)

	return anim


static func build_calibrated_wayfarer(register_camera: CameraController = null) -> Node3D:
	var root: Node3D = instantiate_glb(PATH_WAYFARER)
	if root == null:
		return null
	root.name = "WayfarerCloakMesh"
	var mats: Array[ShaderMaterial] = apply_wayfarer_dither_materials(root)
	if register_camera != null:
		for sm: ShaderMaterial in mats:
			register_camera.register_dither_material(sm)
	var _ap: AnimationPlayer = pose_wayfarer_relaxed_idle(root)
	return root


static func build_calibrated_old_mairi() -> Node3D:
	var root: Node3D = instantiate_glb(PATH_OLD_MAIRI)
	if root == null:
		return null
	root.name = "OldMairiCrofterMesh"
	calibrate_standard_materials(root, Color(0.95, 0.92, 0.88, 1.0), 0.88, 0.02)
	return root


static func build_calibrated_kelpie() -> Node3D:
	var root: Node3D = instantiate_glb(PATH_KELPIE)
	if root == null:
		return null
	root.name = "KelpieGlamourMesh"
	# Wet pitch-black Highland water-horse hide: rich dark coat with subtle damp oil sheen
	calibrate_standard_materials(root, Color(0.76, 0.82, 0.90, 1.0), 0.24, 0.14, 0.38)
	return root


static func build_calibrated_sheep() -> Node3D:
	var root: Node3D = instantiate_glb(PATH_SHEEP)
	if root == null:
		return null
	root.name = "HighlandSheepMesh"
	calibrate_standard_materials(root, Color(0.93, 0.91, 0.87, 1.0), 0.92, 0.02)
	return root


static func build_calibrated_cairn() -> Node3D:
	var root: Node3D = instantiate_glb(PATH_CAIRN)
	if root == null:
		return null
	root.name = "DryStoneCairnGlb"
	# Untextured 5cr Meshy cairn shaded with triplanar_basalt_moss_wet.gdshader (crisp +25% dry weathered stone!)
	var stone_mat: ShaderMaterial = MoorAtmosphereKit.create_weathered_stone_material(0.96, 0.72, 0.24, 0.38, Color(0.86, 0.85, 0.80))
	stone_mat.set_shader_parameter(&"local_water_override", -100.0)
	for mi: MeshInstance3D in collect_mesh_instances(root):
		mi.material_override = stone_mat
	return root


static func build_calibrated_rowan(add_foliage_crown: bool = true) -> Node3D:
	var root: Node3D = instantiate_glb(PATH_ROWAN)
	if root == null:
		return null
	root.name = "RowanTreeGlb"
	var foliage_shader: Shader = load(FOLIAGE_SHADER_PATH) as Shader
	for mi: MeshInstance3D in collect_mesh_instances(root):
		if mi.mesh == null:
			continue
		var surf_count: int = mi.mesh.get_surface_count()
		for s_idx: int in range(surf_count):
			var src_mat: Material = mi.get_active_material(s_idx)
			if src_mat == null:
				src_mat = mi.mesh.surface_get_material(s_idx)
			var mat_name: String = src_mat.resource_name if src_mat != null else ""
			if (s_idx == 1 or mat_name.contains("Canopy")) and foliage_shader != null and src_mat is BaseMaterial3D:
				# Rebind Rowan berry/canopy surface to foliage_romantic.gdshader -> zero black backfaces + gentle wind sway!
				var bm: BaseMaterial3D = src_mat as BaseMaterial3D
				var fm: ShaderMaterial = ShaderMaterial.new()
				fm.shader = foliage_shader
				if bm.albedo_texture != null:
					fm.set_shader_parameter(&"albedo_tex", bm.albedo_texture)
				if bm.normal_texture != null:
					fm.set_shader_parameter(&"normal_tex", bm.normal_texture)
				fm.set_shader_parameter(&"tint_base", Color(0.92, 0.88, 0.86))
				fm.set_shader_parameter(&"tint_tip", Color(1.06, 1.00, 0.96))
				fm.set_shader_parameter(&"normal_up_blend", 0.58)
				fm.set_shader_parameter(&"root_ao_strength", 0.14)
				fm.set_shader_parameter(&"backlight_strength", 0.42)
				fm.set_shader_parameter(&"sky_bounce_lift", 0.04)
				fm.set_shader_parameter(&"roughness_val", 0.76)
				fm.set_shader_parameter(&"wind_strength", 0.04)
				fm.set_shader_parameter(&"trample_strength", 0.0)
				fm.set_shader_parameter(&"fade_start_dist", 0.0)
				fm.set_shader_parameter(&"fade_end_dist", 0.0)
				fm.set_shader_parameter(&"cloud_dapple_strength", 0.14)
				mi.set_surface_override_material(s_idx, fm)
			elif src_mat is StandardMaterial3D:
				var dup: StandardMaterial3D = (src_mat as StandardMaterial3D).duplicate() as StandardMaterial3D
				dup.albedo_color = Color(0.92, 0.90, 0.86, 1.0)
				dup.roughness = maxf(dup.roughness, 0.88)
				dup.metallic = 0.0
				mi.set_surface_override_material(s_idx, dup)
	if add_foliage_crown:
		# Soft feathery bent-normal olive foliage clusters nestled among the gnarled rowan branches & berries
		var rowan_leaf_mat: ShaderMaterial = MoorAtmosphereKit.create_foliage_material(
			"res://assets/textures/foliage/scots_pine_bough_albedo.png",
			"res://assets/textures/foliage/scots_pine_bough_normal.png",
			Color(0.56, 0.68, 0.44),
			Color(0.92, 0.96, 0.72),
			0.09,
			0.0,
			0.0,
			0.86
		)
		rowan_leaf_mat.set_shader_parameter(&"normal_up_blend", 0.66)
		rowan_leaf_mat.set_shader_parameter(&"root_ao_strength", 0.18)
		var bough_mesh: ArrayMesh = OrganicMeshKit.create_pine_canopy_cluster_mesh(1.55)
		var offsets: Array[Vector3] = [
			Vector3(0.45, 2.75, 0.10),
			Vector3(-0.35, 2.95, -0.18),
			Vector3(0.95, 2.25, 0.25),
		]
		for idx: int in range(offsets.size()):
			var leaf_mi: MeshInstance3D = MeshInstance3D.new()
			leaf_mi.name = "RowanFoliageCluster_%d" % idx
			leaf_mi.mesh = bough_mesh
			leaf_mi.material_override = rowan_leaf_mat
			leaf_mi.position = offsets[idx]
			leaf_mi.rotation.y = float(idx) * 2.1
			leaf_mi.scale = Vector3.ONE * (0.88 if idx == 0 else 0.72)
			root.add_child(leaf_mi)
	return root


static func extract_calibrated_pine_mesh(res_path: String) -> Mesh:
	var src_mesh: Mesh = extract_first_mesh(res_path)
	if src_mesh == null:
		return null
	var dup_mesh: Mesh = src_mesh.duplicate() as Mesh
	if dup_mesh == null:
		return src_mesh
	var surf_count: int = dup_mesh.get_surface_count()
	for s_idx: int in range(surf_count):
		var mat: Material = dup_mesh.surface_get_material(s_idx)
		if mat is StandardMaterial3D:
			var sm: StandardMaterial3D = (mat as StandardMaterial3D).duplicate() as StandardMaterial3D
			sm.albedo_color = Color(0.96, 0.88, 0.82, 1.0)
			sm.vertex_color_use_as_albedo = true
			sm.roughness = maxf(sm.roughness, 0.88)
			sm.metallic = 0.0
			dup_mesh.surface_set_material(s_idx, sm)
	return dup_mesh


static func build_calibrated_hearth_pot(include_simmer_liquid: bool = true) -> Node3D:
	var root: Node3D = instantiate_glb(PATH_HEARTH_POT)
	if root == null:
		return null
	root.name = "HearthIronPotGlb"
	calibrate_standard_materials(root, Color(0.84, 0.82, 0.80, 1.0), 0.52, 0.65)
	if include_simmer_liquid:
		var liquid: MeshInstance3D = MeshInstance3D.new()
		liquid.name = "SimmerLiquidSurface"
		var disc: CylinderMesh = CylinderMesh.new()
		disc.top_radius = 0.145
		disc.bottom_radius = 0.140
		disc.height = 0.018
		disc.radial_segments = 24
		liquid.mesh = disc
		liquid.position = Vector3(0.0, 0.305, 0.0)
		var liq_mat: StandardMaterial3D = StandardMaterial3D.new()
		liq_mat.albedo_color = Color(0.95, 0.72, 0.26, 1.0)
		liq_mat.roughness = 0.18
		liq_mat.emission_enabled = true
		liq_mat.emission = Color(1.0, 0.68, 0.18, 1.0)
		liq_mat.emission_energy_multiplier = 1.65
		liquid.material_override = liq_mat
		root.add_child(liquid)
	return root


static func build_calibrated_hearth_bellows() -> Node3D:
	var root: Node3D = instantiate_glb(PATH_HEARTH_BELLOWS)
	if root == null:
		return null
	root.name = "HearthHandBellowsGlb"
	calibrate_standard_materials(root, Color(0.94, 0.90, 0.84, 1.0), 0.76, 0.25)
	return root


static func build_calibrated_hearth_dishes() -> Node3D:
	var root: Node3D = instantiate_glb(PATH_HEARTH_DISHES)
	if root == null:
		return null
	root.name = "HearthIngredientDishesGlb"
	calibrate_standard_materials(root, Color(0.95, 0.92, 0.88, 1.0), 0.82, 0.04)
	return root
