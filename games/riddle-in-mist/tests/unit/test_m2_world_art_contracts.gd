extends GutTest

const LOCH_MOR_SCENE_PATH: String = "res://scenes/domains/loch_mor/loch_mor_domain.tscn"


func before_each() -> void:
	WorldState.reset_for_test()
	InputRouter.reset_for_test()
	SaveCoordinator.reset_for_test("user://test_saves_m2_1_world_art")


func after_each() -> void:
	WorldState.reset_for_test()
	InputRouter.reset_for_test()
	SaveCoordinator.reset_for_test()


func _to_float(val: Variant, fallback: float = -999.0) -> float:
	if val is float:
		var f: float = val
		return f
	if val is int:
		var i: int = val
		return float(i)
	return fallback


func _to_string_name(val: Variant) -> StringName:
	if val is StringName:
		var sn: StringName = val
		return sn
	if val is String:
		var s: String = val
		return StringName(s)
	return &""


func test_domain_cell_syncs_surge_water_height_global_shader_param_and_preserves_m0_fallback() -> void:
	var cell: DomainCell = DomainCell.new()
	cell.surge_dry_height = 0.0
	cell.surge_flood_height = 1.15
	cell.floodable_ledge_top_y = 0.65

	var ledge: MeshInstance3D = MeshInstance3D.new()
	ledge.name = "M0Ledge"
	var std_mat: StandardMaterial3D = StandardMaterial3D.new()
	std_mat.roughness = 0.78
	ledge.material_override = std_mat
	cell.add_child(ledge)
	cell.floodable_ledge_mesh_path = NodePath("M0Ledge")

	add_child_autofree(cell)

	assert_true(ProjectSettings.has_setting("shader_globals/surge_water_height"), "project.godot must declare global shader param surge_water_height")

	cell.set_surge_water_height_immediate(0.0)
	assert_almost_eq(cell.last_synced_surge_shader_height, 0.0, 0.001, "DomainCell must sync dry surge_water_height to 0.0")
	var dry_raw: Variant = RenderingServer.global_shader_parameter_get(&"surge_water_height")
	if dry_raw != null:
		assert_almost_eq(_to_float(dry_raw), 0.0, 0.001, "Dry surge_water_height global shader param must sync to 0.0")
	assert_almost_eq(std_mat.roughness, 0.78, 0.01, "M0 StandardMaterial3D dry roughness fallback must remain intact")

	cell.set_surge_water_height_immediate(1.15)
	assert_almost_eq(cell.last_synced_surge_shader_height, 1.15, 0.001, "DomainCell must sync peak surge_water_height to 1.15")
	var wet_raw: Variant = RenderingServer.global_shader_parameter_get(&"surge_water_height")
	if wet_raw != null:
		assert_almost_eq(_to_float(wet_raw), 1.15, 0.001, "Peak surge_water_height global shader param must sync to 1.15")
	assert_almost_eq(std_mat.roughness, 0.18, 0.01, "M0 StandardMaterial3D wet roughness fallback must remain intact")


func test_terrain_tile_terrain3d_slot_mapping_preserves_zone_precedence() -> void:
	var root: Node3D = Node3D.new()
	add_child_autofree(root)

	var terrain: Terrain3D = LochMorTerrainField.build_terrain3d(root)
	assert_not_null(terrain)
	assert_eq(terrain.collision_layer, 1, "Terrain3D collision must sit strictly on layer 1 (WORLD_GEOMETRY)")

	var tile: TerrainTile = TerrainTile.new()
	tile.default_surface_id = &"HEATHER_MOOR"
	root.add_child(tile)
	tile.bind_terrain3d(terrain, LochMorTerrainField.get_slot_to_surface_map())

	# Explicit zone registered over tarn must strictly beat Terrain3D slot fallback
	tile.register_zone(Rect2(98.0, -24.0, 1.75, 68.0), &"MIRE_MARGIN")
	tile.register_zone(Rect2(99.75, -24.0, 80.0, 68.0), &"LETHAL_BOG_TARN")

	assert_eq(tile.sample_terrain_splat(Vector3(98.8, 0.0, 10.0)), &"MIRE_MARGIN", "Registered SplatZone must beat Terrain3D fallback")
	assert_eq(tile.sample_terrain_splat(Vector3(120.0, -1.0, 10.0)), &"LETHAL_BOG_TARN", "Registered lethal tarn zone must beat Terrain3D fallback")

	# Bare Terrain3D positions outside registered zones resolve mapped CC0 texture slots cleanly
	var peat_sample: StringName = tile.sample_terrain_splat(Vector3(76.0, 1.0, -14.0))
	assert_eq(peat_sample, &"WET_PEAT", "Low shoreline basin slot 2 must map to WET_PEAT")

	var trail_sample: StringName = tile.sample_terrain_splat(Vector3(14.0, 5.5, 4.0))
	assert_eq(trail_sample, &"SHEEP_TRAIL", "SheepTrailMid corridor slot 3 must map to SHEEP_TRAIL")

	var basalt_sample: StringName = tile.sample_terrain_splat(Vector3(-106.0, 17.5, -71.5))
	assert_eq(basalt_sample, &"DRY_BASALT", "Steep 24-deg scree slope slot 1 must map to DRY_BASALT")

	# Out-of-bounds world coordinate falls back gracefully to default_surface_id
	assert_eq(tile.sample_terrain_splat(Vector3(900.0, 0.0, 900.0)), &"HEATHER_MOOR")


func test_loch_mor_m2_atmosphere_colliders_glamour_and_croft_lights() -> void:
	var packed: Resource = load(LOCH_MOR_SCENE_PATH)
	assert_true(packed is PackedScene)
	var domain: LochMorDomain = (packed as PackedScene).instantiate() as LochMorDomain
	add_child_autofree(domain)

	# 1. MoorAtmosphereKit AgX + Split-Ambient + Fog Curtain + SSAO (SDFGI/SSIL OFF)
	var env: Environment = domain.world_env.environment
	assert_not_null(env)
	assert_eq(env.tonemap_mode, Environment.TONE_MAPPER_AGX, "Loch Mór must use TONE_MAPPER_AGX")
	assert_eq(env.fog_mode, Environment.FOG_MODE_DEPTH, "Loch Mór must use FOG_MODE_DEPTH")
	assert_gte(env.fog_depth_end, 180.0)
	assert_lte(env.fog_depth_end, 240.0)
	assert_true(env.ssao_enabled, "SSAO must be enabled for prop grounding")
	assert_false(env.sdfgi_enabled, "SDFGI must remain strictly OFF (ADR-002/003)")
	assert_false(env.ssil_enabled, "SSIL must remain OFF for Apple Silicon iGPU headroom")
	assert_true(env.volumetric_fog_enabled, "VolumetricFog must be enabled for croft AreaLight3D mist-slicing")
	assert_not_null(domain.get_node_or_null("TarnMistVolume"), "Localized TarnMistVolume must exist")

	# 2. FresnelStarTarn shader glamour_intensity responds smoothly to RESOLVED_GLEN
	assert_not_null(domain.tarn_water_mat, "DynamicSurgeWaterPlane must use FresnelStarTarn ShaderMaterial")
	assert_almost_eq(_to_float(domain.tarn_water_mat.get_shader_parameter(&"glamour_intensity")), 1.0, 0.001)
	assert_not_null(domain.star_glamour_root, "StarGlamourPoints must remain non-null for KelpieController")

	EventBus.myth_state_changed.emit(&"kelpie_loch_mor", MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING, MythEncounterFSM.STATE_RESOLVED_GLEN)
	assert_almost_eq(domain.get_tarn_glamour_target(), 0.0, 0.001, "RESOLVED_GLEN must target glamour_intensity = 0.0")
	for _step: int in range(36):
		domain._process(1.0 / 60.0)
	assert_almost_eq(domain.get_tarn_glamour_intensity(), 0.0, 0.01, "glamour_intensity must finish fading to 0.0 within 0.6s")
	assert_almost_eq(_to_float(domain.tarn_water_mat.get_shader_parameter(&"glamour_intensity")), 0.0, 0.01)

	EventBus.myth_state_changed.emit(&"kelpie_loch_mor", MythEncounterFSM.STATE_RESOLVED_GLEN, MythEncounterFSM.STATE_DORMANT_INVESTIGATION)
	assert_almost_eq(domain.get_tarn_glamour_target(), 1.0, 0.001, "DORMANT_INVESTIGATION must restore glamour target to 1.0")

	# 3. Zero collider/layer drift on gameplay-critical Mantle & Promontory shelves
	_assert_slab_contract(domain, "RowanMantleShelf_1", Vector3(-46.0, 8.9, 32.0), Vector3(32.0, 1.8, 8.0), 11, &"DRY_BASALT")
	_assert_slab_contract(domain, "RowanMantleShelf_2", Vector3(-44.0, 10.7, 44.0), Vector3(32.0, 1.8, 16.0), 11, &"DRY_BASALT")
	_assert_slab_contract(domain, "UpperDryBasaltShelf", Vector3(83.0, 0.825, 10.0), Vector3(14.0, 1.65, 18.0), 11, &"DRY_BASALT")
	_assert_slab_contract(domain, "LowerBasaltRim", Vector3(94.0, 0.325, 10.0), Vector3(8.0, 0.65, 14.0), 3, &"DRY_BASALT")

	# 4. Terrain3D stays safely beneath gameplay pads (zero collider snagging)
	assert_lte(LochMorTerrainField.sample_height(-130.0, -90.0), 24.0, "Terrain must sit at/below ArrivalRidgeDeck (+24.0m)")
	assert_lte(LochMorTerrainField.sample_height(-12.0, -8.0), 8.0, "Terrain must sit at/below CroftYardPad (+8.0m)")
	assert_lte(LochMorTerrainField.sample_height(83.0, 10.0), 1.65, "Terrain must sit below UpperDryBasaltShelf (+1.65m)")
	assert_lte(LochMorTerrainField.sample_height(94.0, 10.0), 0.65, "Terrain must sit below LowerBasaltRim (+0.65m)")
	assert_lte(LochMorTerrainField.sample_height(138.0, 10.0), -1.0, "Tarn basin must be carved well below water level")

	# 5. Old Mairi Croft uses AreaLight3D beacons + zero OmniLight3D shadow passes + preserved rig/forage contracts
	var croft: Node = domain.domain_cell.find_child("OldMairiCroft", true, false)
	assert_not_null(croft)
	assert_true(croft.get_node_or_null("HearthDoorAreaLight") is AreaLight3D, "Croft doorway must use AreaLight3D")
	assert_true(croft.get_node_or_null("CroftWindowBeaconAreaLightNW") is AreaLight3D, "Croft NW beacon must use AreaLight3D")
	for child: Node in croft.get_children():
		if child is OmniLight3D:
			var omni: OmniLight3D = child as OmniLight3D
			assert_false(omni.shadow_enabled, "Zero OmniLight3D shadow passes permitted (ADR-003)")

	assert_not_null(domain.old_mairi_rig.get_node_or_null("Torso"))
	assert_not_null(domain.old_mairi_rig.get_node_or_null("Head"))
	assert_not_null(domain.old_mairi_rig.get_node_or_null("StirArm"))

	for fnode: ForageNode in domain.get_forage_nodes():
		assert_not_null(fnode.get_node_or_null("HarvestVisual"), "ForageNode %s must keep HarvestVisual child" % fnode.name)

	assert_not_null(domain.biome_dressing_root, "LochMorBiomeDresser must populate ecological MultiMesh dressing")

	# 6. ADR-015 Lush Romantic Woodland (40-55 MultiMesh pines, >= 2.8m trunk clearance, trunk-only CylinderShape3D colliders)
	var pine_count: int = int(_to_float(domain.biome_dressing_root.get_meta(&"rendered_pine_count"), 0.0))
	assert_gte(pine_count, 40, "Lush Romantic Woodland must render >= 40 Scots pines (ADR-015)")
	assert_lte(pine_count, 55, "Lush Romantic Woodland must render <= 55 Scots pines (ADR-015)")

	var multimesh_pine_instances: int = 0
	for child: Node in domain.biome_dressing_root.get_children():
		if child is MultiMeshInstance3D and child.name.begins_with("CaledonianPineTrunks_"):
			var mmi: MultiMeshInstance3D = child as MultiMeshInstance3D
			if mmi.multimesh != null:
				multimesh_pine_instances += mmi.multimesh.instance_count
	assert_eq(multimesh_pine_instances, pine_count, "Rendered MultiMesh pine trunk instances must match reported pine_count")

	var min_clearance_m: float = _to_float(domain.biome_dressing_root.get_meta(&"min_pine_clearance_m"), 0.0)
	assert_gte(min_clearance_m, 2.8, "All Caledonian Scots pines must enforce >= 2.8m clean lower trunk clearance (ADR-008)")

	var trunk_collider_root: Node = domain.biome_dressing_root.get_node_or_null("CaledonianPineTrunkColliders")
	assert_not_null(trunk_collider_root, "Walkable Caledonian pines must host trunk-only CylinderShape3D colliders")
	if trunk_collider_root != null:
		assert_gt(trunk_collider_root.get_child_count(), 30)

	# 7. PINE_NEEDLE_DUFF surface profile loads & resolves cleanly in the SW Caledonian Grove
	var duff_profile: SurfaceProfile = domain.surface_provider.get_profile(&"PINE_NEEDLE_DUFF")
	assert_not_null(duff_profile)
	assert_eq(duff_profile.surface_id, &"PINE_NEEDLE_DUFF", "SurfaceQueryProvider must load pine_needle_duff.tres")
	assert_almost_eq(duff_profile.speed_multiplier, 0.96, 0.001, "PINE_NEEDLE_DUFF speed_multiplier must be 0.96")
	assert_true(duff_profile.allow_breadcrumb_save, "PINE_NEEDLE_DUFF must allow breadcrumb saves")
	assert_false(duff_profile.is_lethal_hazard)

	var sw_grove_splat: StringName = domain.terrain_tile.sample_terrain_splat(Vector3(-54.0, 8.0, 44.0))
	assert_eq(sw_grove_splat, &"PINE_NEEDLE_DUFF", "SW Caledonian Grove must resolve PINE_NEEDLE_DUFF in TerrainTile")
	var sw_grove_resolved: SurfaceQueryResult = domain.surface_provider.resolve_surface_state(
		Vector3(-54.0, 8.0, 44.0),
		-1000.0,
		0.55,
		Vector3.ZERO,
		false,
		&"",
		Vector3.UP,
		false,
		sw_grove_splat
	)
	assert_eq(sw_grove_resolved.surface_id, &"PINE_NEEDLE_DUFF")
	assert_almost_eq(sw_grove_resolved.profile.speed_multiplier, 0.96, 0.001)

	# 8. Fallen pine Mantle logs (>= 2 logs on CLIMBABLE_LEDGE Layer 4 with height strictly in 0.45..2.2m)
	var logs_root: Node = domain.biome_dressing_root.get_node_or_null("FallenPineMantleLogs")
	assert_not_null(logs_root, "SW Caledonian Grove must host FallenPineMantleLogs")
	var valid_logs: int = 0
	if logs_root != null:
		for child: Node in logs_root.get_children():
			if child is StaticBody3D:
				var log_body: StaticBody3D = child as StaticBody3D
				assert_true((log_body.collision_layer & 8) != 0, "%s must include CLIMBABLE_LEDGE (Layer 4)" % log_body.name)
				assert_true((log_body.collision_layer & 2) != 0, "%s must include SURFACE_MESH (Layer 2)" % log_body.name)
				assert_true((log_body.collision_layer & 1) != 0, "%s must include WORLD_GEOMETRY (Layer 1)" % log_body.name)
				var log_h: float = _to_float(log_body.get_meta(&"mantle_height_m"), 0.0)
				assert_gt(log_h, 0.45, "%s height must exceed Auto-Step 0.45m bound" % log_body.name)
				assert_lte(log_h, 2.2, "%s height must sit within <= 2.2m Mantle bound" % log_body.name)
				valid_logs += 1
	assert_gte(valid_logs, 2, "Must place >= 2 pale-lichen fallen pine Mantle logs in the SW Caledonian Grove")

	# 9. Arrival Ridge crest drop-off leaves 145m Ridge -> Croft amber beacon sightline unobstructed
	assert_lt(LochMorTerrainField.sample_height(-122.0, -84.0), 23.65, "Terrain past Arrival Ridge lip must drop below Croft sightline ray")

	# 10. M2.2a Anti-cloning woodland variety, 24x24m foliage chunking, Living Mist, Thin-Place Charm & Living Sheep
	var stats: Dictionary = LochMorBiomeDresser.get_biome_stats(domain.biome_dressing_root)
	assert_gte(int(_to_float(stats.get("heather_chunk_count", 0), 0.0)), 4, "Heather must be partitioned into 24x24m spatial chunks (ADR-016)")
	assert_gte(int(_to_float(stats.get("reed_chunk_count", 0), 0.0)), 2, "Reeds must be partitioned into 24x24m spatial chunks (ADR-016)")
	assert_gte(_to_float(stats.get("pine_yaw_span_rad", 0.0), 0.0), 4.5, "Scots pines must span full 360-deg anti-cloning yaw distribution (ADR-016)")
	assert_not_null(domain.get_node_or_null("GroveMistVolume"), "Sheltered SW GroveMistVolume must exist (M2_ART_BIBLE §2.4)")
	assert_not_null(croft.get_node_or_null("RowanLintelCharm"), "Old Mairi croft doorway must host red-thread RowanLintelCharm")
	assert_true(domain.sheep_herd_controller is SheepHerdController, "SheepHerd must be powered by living SheepHerdController")
	assert_gte(domain.sheep_herd_controller.get_sheep_count(), 5)
	assert_lte(domain.sheep_herd_controller.get_sheep_count(), 7)

	# Verify radial resolve ripple sweeps outward on RESOLVED_GLEN
	EventBus.myth_state_changed.emit(&"kelpie_loch_mor", MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING, MythEncounterFSM.STATE_RESOLVED_GLEN)
	domain._process(0.25)
	assert_gt(domain.get_resolve_ripple_radius(), 5.0, "RESOLVED_GLEN must sweep resolve_ripple_radius outward across tarn")
	assert_gt(_to_float(domain.tarn_water_mat.get_shader_parameter(&"resolve_ripple_radius"), -1.0), 5.0)


func _assert_slab_contract(
	domain: LochMorDomain,
	node_name: String,
	expected_pos: Vector3,
	expected_size: Vector3,
	expected_layer: int,
	expected_surface: StringName
) -> void:
	var body: StaticBody3D = domain.domain_cell.find_child(node_name, true, false) as StaticBody3D
	assert_not_null(body, "Missing required collider %s" % node_name)
	if body == null:
		return
	assert_almost_eq(body.position.x, expected_pos.x, 0.001, "%s X drift" % node_name)
	assert_almost_eq(body.position.y, expected_pos.y, 0.001, "%s Y drift" % node_name)
	assert_almost_eq(body.position.z, expected_pos.z, 0.001, "%s Z drift" % node_name)
	assert_eq(body.collision_layer, expected_layer, "%s physics layer drift" % node_name)
	var actual_surface: StringName = _to_string_name(body.get_meta(&"surface_id"))
	assert_eq(actual_surface, expected_surface, "%s surface_id drift" % node_name)
	var found_box: BoxShape3D = null
	for c: Node in body.get_children():
		if c is CollisionShape3D:
			var cs: CollisionShape3D = c as CollisionShape3D
			if cs.shape is BoxShape3D:
				found_box = cs.shape as BoxShape3D
				break
	assert_not_null(found_box, "%s must retain BoxShape3D collider" % node_name)
	if found_box != null:
		assert_almost_eq(found_box.size.x, expected_size.x, 0.001, "%s BoxShape size X drift" % node_name)
		assert_almost_eq(found_box.size.y, expected_size.y, 0.001, "%s BoxShape size Y drift" % node_name)
		assert_almost_eq(found_box.size.z, expected_size.z, 0.001, "%s BoxShape size Z drift" % node_name)


func test_m2_2b_glb_mount_points_dither_hearth_kit_and_collider_parity() -> void:
	var packed: Resource = load(LOCH_MOR_SCENE_PATH)
	assert_true(packed is PackedScene)
	var domain: LochMorDomain = (packed as PackedScene).instantiate() as LochMorDomain
	add_child_autofree(domain)

	# 1. PlayerGreybox mounts WayfarerCloakMesh inside VisualRig/TorsoPivot with opaque dither_fade.gdshader wired to CameraController
	var player: PlayerController = domain.player
	assert_not_null(player)
	var torso_pivot: Node = player.get_node_or_null("VisualRig/TorsoPivot")
	assert_not_null(torso_pivot)
	var wayfarer_mesh_root: Node3D = torso_pivot.get_node_or_null("WayfarerCloakMesh") as Node3D
	assert_not_null(wayfarer_mesh_root, "PlayerGreybox/VisualRig/TorsoPivot must mount WayfarerCloakMesh")
	var wayfarer_meshes: Array[MeshInstance3D] = GlbAssetKit.collect_mesh_instances(wayfarer_mesh_root)
	assert_gt(wayfarer_meshes.size(), 0, "WayfarerCloakMesh must contain MeshInstance3D geometry")

	var cam: CameraController = player.camera_controller
	assert_not_null(cam)
	var dither_mats: Array[ShaderMaterial] = []
	for mi: MeshInstance3D in wayfarer_meshes:
		if mi.mesh == null:
			continue
		for s_idx: int in range(mi.mesh.get_surface_count()):
			var mat: Material = mi.get_active_material(s_idx)
			assert_true(mat is ShaderMaterial, "WayfarerCloakMesh surface %d must use ShaderMaterial" % s_idx)
			if mat is ShaderMaterial:
				var sm: ShaderMaterial = mat as ShaderMaterial
				assert_not_null(sm.shader)
				assert_eq(sm.shader.resource_path, GlbAssetKit.DITHER_SHADER_PATH, "WayfarerCloakMesh must use opaque dither_fade.gdshader")
				assert_true(cam._dither_materials.has(sm), "CameraController must register WayfarerCloakMesh dither material")
				dither_mats.append(sm)
	assert_gt(dither_mats.size(), 0, "At least one WayfarerCloakMesh dither ShaderMaterial must be wired")

	assert_almost_eq(cam.get_dither_alpha(), 1.0, 0.01, "Initial dither_alpha must be 1.0 at OTS arm distance")
	var prev_arm: float = cam._collision_arm_spring.value
	cam._collision_arm_spring.value = 0.42
	cam._apply_dither_and_fog()
	var faded_alpha: float = cam.get_dither_alpha()
	assert_lt(faded_alpha, 0.5, "Compressed arm < 0.65m must drive CameraController.get_dither_alpha() < 0.5")
	assert_gt(faded_alpha, 0.2, "0.42m arm must keep partial dither fade above 0.2")
	for sm: ShaderMaterial in dither_mats:
		assert_almost_eq(_to_float(sm.get_shader_parameter(&"dither_alpha")), faded_alpha, 0.001, "Wayfarer dither_alpha uniform must mirror CameraController")
	cam._collision_arm_spring.value = prev_arm
	cam._apply_dither_and_fog()
	assert_almost_eq(cam.get_dither_alpha(), 1.0, 0.01, "Restored arm length must return dither_alpha to 1.0")

	var player_cs: CollisionShape3D = player.get_node_or_null("CollisionShape3D") as CollisionShape3D
	assert_not_null(player_cs)
	assert_true(player_cs.shape is CapsuleShape3D, "PlayerGreybox collider must remain CapsuleShape3D")
	if player_cs.shape is CapsuleShape3D:
		var cap: CapsuleShape3D = player_cs.shape as CapsuleShape3D
		assert_almost_eq(cap.radius, 0.35, 0.001, "Player CapsuleShape3D radius must stay 0.35m")
		assert_almost_eq(cap.height, 1.75, 0.001, "Player CapsuleShape3D height must stay 1.75m")

	# 2. OldMairiRig mounts OldMairiCrofterMesh while preserving Torso, Head, and StirArm
	assert_not_null(domain.old_mairi_rig)
	var mairi_glb: Node = domain.old_mairi_rig.find_child("OldMairiCrofterMesh", true, false)
	assert_not_null(mairi_glb, "OldMairiRig must mount OldMairiCrofterMesh")
	assert_gt(GlbAssetKit.collect_mesh_instances(mairi_glb).size(), 0)
	assert_not_null(domain.old_mairi_rig.get_node_or_null("Torso"), "OldMairiRig must preserve Torso")
	assert_not_null(domain.old_mairi_rig.get_node_or_null("Head"), "OldMairiRig must preserve Head")
	assert_not_null(domain.old_mairi_rig.get_node_or_null("StirArm"), "OldMairiRig must preserve StirArm")

	# 3. KelpieController mounts KelpieGlamourMesh while preserving GlamourStarCrown, RowanSnareCordRing, ShockwaveTelegraphRing
	assert_not_null(domain.kelpie_controller)
	var kelpie_glb: Node = domain.kelpie_controller.find_child("KelpieGlamourMesh", true, false)
	assert_not_null(kelpie_glb, "KelpieController must mount KelpieGlamourMesh")
	assert_gt(GlbAssetKit.collect_mesh_instances(kelpie_glb).size(), 0)
	assert_not_null(domain.kelpie_controller.find_child("GlamourStarCrown", true, false), "Kelpie must preserve GlamourStarCrown socket")
	assert_not_null(domain.kelpie_controller.find_child("RowanSnareCordRing", true, false), "Kelpie must preserve RowanSnareCordRing socket")
	assert_not_null(domain.kelpie_controller.find_child("ShockwaveTelegraphRing", true, false), "Kelpie must preserve ShockwaveTelegraphRing socket")

	# 4. SheepHerd mounts HighlandSheepMesh on every spawned sheep (5..7 sheep)
	var herd: SheepHerdController = domain.sheep_herd_controller
	assert_not_null(herd)
	var sheep_total: int = herd.get_sheep_count()
	assert_gte(sheep_total, 5)
	assert_lte(sheep_total, 7)
	for s_idx: int in range(sheep_total):
		var s_root: Node3D = herd.get_sheep_root(s_idx)
		assert_not_null(s_root)
		var sheep_glb: Node = s_root.find_child("HighlandSheepMesh", true, false)
		assert_not_null(sheep_glb, "Sheep %d must mount HighlandSheepMesh" % s_idx)
		assert_gt(GlbAssetKit.collect_mesh_instances(sheep_glb).size(), 0)

	# 5. LochMorBiomeDressing uses 2 distinct Scots pine MultiMeshInstance3D buckets + foliage_romantic.gdshader + >= 2.8m clearance
	var biome: Node3D = domain.biome_dressing_root
	assert_not_null(biome)
	var pine_bucket_0: MultiMeshInstance3D = biome.get_node_or_null("CaledonianPineTrunks_0") as MultiMeshInstance3D
	var pine_bucket_1: MultiMeshInstance3D = biome.get_node_or_null("CaledonianPineTrunks_1") as MultiMeshInstance3D
	assert_not_null(pine_bucket_0, "LochMorBiomeDressing must host CaledonianPineTrunks_0")
	assert_not_null(pine_bucket_1, "LochMorBiomeDressing must host CaledonianPineTrunks_1")
	if pine_bucket_0 != null and pine_bucket_1 != null:
		assert_not_null(pine_bucket_0.multimesh)
		assert_not_null(pine_bucket_1.multimesh)
		assert_gt(pine_bucket_0.multimesh.instance_count, 0)
		assert_gt(pine_bucket_1.multimesh.instance_count, 0)
		assert_ne(pine_bucket_0.multimesh.mesh, pine_bucket_1.multimesh.mesh, "Two Scots pine buckets must use distinct GLB meshes")

	var canopy_mmi: MultiMeshInstance3D = biome.get_node_or_null("CaledonianPineCanopiesMultiMesh") as MultiMeshInstance3D
	if canopy_mmi != null:
		assert_true(canopy_mmi.visible, "CaledonianPineCanopiesMultiMesh must be visible when present")
		var canopy_mat: ShaderMaterial = canopy_mmi.material_override as ShaderMaterial
		assert_not_null(canopy_mat)
		if canopy_mat != null and canopy_mat.shader != null:
			assert_eq(canopy_mat.shader.resource_path, GlbAssetKit.FOLIAGE_SHADER_PATH)
	else:
		# Custom 2-variant GLB pines include integrated crowns; confirm foliage_romantic.gdshader is active on biome foliage chunks
		var romantic_foliage_chunks: int = 0
		for child: Node in biome.get_children():
			if child is MultiMeshInstance3D:
				var mmi: MultiMeshInstance3D = child as MultiMeshInstance3D
				if mmi.visible and mmi.material_override is ShaderMaterial:
					var f_sm: ShaderMaterial = mmi.material_override as ShaderMaterial
					if f_sm.shader != null and f_sm.shader.resource_path == GlbAssetKit.FOLIAGE_SHADER_PATH:
						romantic_foliage_chunks += 1
		assert_gt(romantic_foliage_chunks, 0, "LochMorBiomeDressing must have visible foliage_romantic.gdshader MultiMesh layers")

	var min_clearance_m: float = _to_float(biome.get_meta(&"min_pine_clearance_m"), 0.0)
	assert_gte(min_clearance_m, 2.8, "min_pine_clearance_m must remain >= 2.8m")

	# 6. DryStoneCairnMesh mounts DryStoneCairnGlb (triplanar_basalt_moss_wet.gdshader) + CylinderShape3D DryStoneCairnCollider
	var cairn: Node3D = domain.domain_cell.find_child("DryStoneCairnMesh", true, false) as Node3D
	assert_not_null(cairn)
	var cairn_glb: Node3D = cairn.get_node_or_null("DryStoneCairnGlb") as Node3D
	assert_not_null(cairn_glb, "DryStoneCairnMesh must mount DryStoneCairnGlb")
	var cairn_meshes: Array[MeshInstance3D] = GlbAssetKit.collect_mesh_instances(cairn_glb)
	assert_gt(cairn_meshes.size(), 0)
	for c_mi: MeshInstance3D in cairn_meshes:
		var c_mat: ShaderMaterial = c_mi.material_override as ShaderMaterial
		assert_not_null(c_mat, "DryStoneCairnGlb must use ShaderMaterial override")
		if c_mat != null and c_mat.shader != null:
			assert_eq(c_mat.shader.resource_path, "res://src/shaders/triplanar_basalt_moss_wet.gdshader")

	var cairn_col: StaticBody3D = cairn.get_node_or_null("DryStoneCairnCollider") as StaticBody3D
	assert_not_null(cairn_col, "DryStoneCairnMesh must host explicit DryStoneCairnCollider")
	assert_eq(_to_string_name(cairn_col.get_meta(&"surface_id")), &"DRY_BASALT")
	var cairn_has_cyl: bool = false
	for child: Node in cairn_col.get_children():
		if child is CollisionShape3D:
			var cs: CollisionShape3D = child as CollisionShape3D
			assert_false(cs.shape is ConcavePolygonShape3D, "DryStoneCairnCollider must not use ConcavePolygonShape3D")
			if cs.shape is CylinderShape3D:
				cairn_has_cyl = true
	assert_true(cairn_has_cyl, "DryStoneCairnCollider must use CylinderShape3D")

	# 7. HearthStoneAnchor mounts split interactive props: HearthIronPot (+SimmerLiquidSurface), HearthHandBellows, HearthIngredientDishes
	assert_not_null(domain.hearth_anchor)
	var pot: Node = domain.hearth_anchor.get_node_or_null("HearthIronPot")
	assert_not_null(pot, "HearthStoneAnchor must mount HearthIronPot")
	assert_not_null(pot.get_node_or_null("SimmerLiquidSurface"), "HearthIronPot must mount SimmerLiquidSurface")
	assert_gt(GlbAssetKit.collect_mesh_instances(pot).size(), 0)
	var bellows: Node = domain.hearth_anchor.get_node_or_null("HearthHandBellows")
	assert_not_null(bellows, "HearthStoneAnchor must mount HearthHandBellows")
	assert_gt(GlbAssetKit.collect_mesh_instances(bellows).size(), 0)
	var dishes: Node = domain.hearth_anchor.get_node_or_null("HearthIngredientDishes")
	assert_not_null(dishes, "HearthStoneAnchor must mount HearthIngredientDishes")
	assert_gt(GlbAssetKit.collect_mesh_instances(dishes).size(), 0)

	# 8. Every RowanTree_* ForageNode mounts RowanTreeGlb, preserves HarvestVisual, and has trunk-only CylinderShape3D RowanTrunkCollider
	var rowan_count: int = 0
	for fnode: ForageNode in domain.get_forage_nodes():
		if fnode.name.begins_with("RowanTree_"):
			rowan_count += 1
			assert_not_null(fnode.get_node_or_null("RowanTreeGlb"), "%s must mount RowanTreeGlb" % fnode.name)
			assert_not_null(fnode.get_node_or_null("HarvestVisual"), "%s must preserve HarvestVisual" % fnode.name)
			var trunk_col: StaticBody3D = fnode.get_node_or_null("RowanTrunkCollider") as StaticBody3D
			assert_not_null(trunk_col, "%s must host RowanTrunkCollider" % fnode.name)
			var rowan_has_cyl: bool = false
			for child: Node in trunk_col.get_children():
				if child is CollisionShape3D:
					var cs: CollisionShape3D = child as CollisionShape3D
					assert_false(cs.shape is ConcavePolygonShape3D, "%s collider must not use ConcavePolygonShape3D" % fnode.name)
					if cs.shape is CylinderShape3D:
						rowan_has_cyl = true
			assert_true(rowan_has_cyl, "%s RowanTrunkCollider must use CylinderShape3D" % fnode.name)
	assert_eq(rowan_count, 3, "Expected all 3 RowanTree_* ForageNodes in LochMorDomain")

	# 9. Zero ConcavePolygonShape3D colliders anywhere in LochMorDomain
	var stack: Array[Node] = [domain]
	while not stack.is_empty():
		var curr: Node = stack.pop_back()
		if curr is CollisionShape3D:
			var cs: CollisionShape3D = curr as CollisionShape3D
			assert_false(
				cs.shape is ConcavePolygonShape3D,
				"Forbidden ConcavePolygonShape3D found on node '%s'" % cs.get_path()
			)
		for child: Node in curr.get_children():
			stack.append(child)

	# 10. CroftHearthInteriorVolume (10.0 x 3.6 x 7.6, layer 64), RowanLintelCharm, & Mantle/Promontory shelves remain 100% intact
	var croft: Node = domain.domain_cell.find_child("OldMairiCroft", true, false)
	assert_not_null(croft)
	var hiv: HearthInteriorVolume = croft.get_node_or_null("CroftHearthInteriorVolume") as HearthInteriorVolume
	assert_not_null(hiv, "CroftHearthInteriorVolume must remain intact")
	assert_eq(hiv.collision_layer, 64, "CroftHearthInteriorVolume must sit on layer 64")
	var hiv_box: BoxShape3D = null
	for child: Node in hiv.get_children():
		if child is CollisionShape3D:
			var cs: CollisionShape3D = child as CollisionShape3D
			if cs.shape is BoxShape3D:
				hiv_box = cs.shape as BoxShape3D
				break
	assert_not_null(hiv_box, "CroftHearthInteriorVolume must use BoxShape3D")
	if hiv_box != null:
		assert_almost_eq(hiv_box.size.x, 10.0, 0.001)
		assert_almost_eq(hiv_box.size.y, 3.6, 0.001)
		assert_almost_eq(hiv_box.size.z, 7.6, 0.001)
	assert_not_null(croft.get_node_or_null("RowanLintelCharm"), "RowanLintelCharm must remain intact")

	_assert_slab_contract(domain, "RowanMantleShelf_1", Vector3(-46.0, 8.9, 32.0), Vector3(32.0, 1.8, 8.0), 11, &"DRY_BASALT")
	_assert_slab_contract(domain, "RowanMantleShelf_2", Vector3(-44.0, 10.7, 44.0), Vector3(32.0, 1.8, 16.0), 11, &"DRY_BASALT")
	_assert_slab_contract(domain, "UpperDryBasaltShelf", Vector3(83.0, 0.825, 10.0), Vector3(14.0, 1.65, 18.0), 11, &"DRY_BASALT")
	_assert_slab_contract(domain, "LowerBasaltRim", Vector3(94.0, 0.325, 10.0), Vector3(8.0, 0.65, 14.0), 3, &"DRY_BASALT")
