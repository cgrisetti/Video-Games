class_name LookDevGym
extends Node3D

## M2.0b Look-Dev Gym Proof (Atmospheric Romantic Realism — Amended ADR-002).
## Builds a 96x96m North Atlantic calibration diorama using Terrain3D v1.1 height-blended
## CC0 PBR strata, bent-normal MultiMesh foliage, triplanar basalt/lichen/wetness slabs,
## split-ambient AgX sky, SSAO/SSIL, VolumetricFog, warm 2500K AreaLight3D croft corner,
## and a deterministic 6-shot --lookdev-capture rig with frame-time telemetry.

const WATER_LEVEL: float = 0.22
const TERRAIN_ORIGIN_XZ: Vector2 = Vector2(-64.0, -64.0)
const TERRAIN_SPACING: float = 0.5
const TERRAIN_GRID: int = 256

var _terrain: Terrain3D = null
var _world_env: WorldEnvironment = null
var _camera: Camera3D = null
var _calibration_rig: Node3D = null
var _shots: Array[Dictionary] = []
var _active_shot_idx: int = 0
var _capture_mode: bool = false
var _out_dir: String = "/tmp/lookdev_sheet"

var _fly_yaw: float = 0.0
var _fly_pitch: float = -0.15


func _ready() -> void:
	_parse_cli_args()

	# Anti-shimmer TAA on viewport (matches look-dev bible for ALPHA_HASH foliage)
	get_viewport().use_taa = true
	get_viewport().scaling_3d_mode = Viewport.SCALING_3D_MODE_BILINEAR

	# Global shader uniforms
	RenderingServer.global_shader_parameter_set(&"surge_water_height", WATER_LEVEL)
	RenderingServer.global_shader_parameter_set(&"player_world_pos", Vector3(0.0, -100.0, 0.0))

	_build_environment_and_lights()
	_build_terrain3d()
	_build_peat_tarn_water()
	_build_basalt_promontory_and_rocks()
	_build_croft_hearth_corner()
	_build_ecological_foliage_and_pines()
	_build_calibration_spheres()
	_setup_cameras_and_shots()

	if _capture_mode:
		_run_capture_sequence()
	else:
		_apply_shot(0)


func _parse_cli_args() -> void:
	for arg: String in OS.get_cmdline_user_args():
		if arg == "--lookdev-capture":
			_capture_mode = true
		elif arg.begins_with("--out="):
			_out_dir = arg.substr(6)


func _unhandled_input(event: InputEvent) -> void:
	if _capture_mode:
		return
	if event is InputEventKey:
		var key_ev := event as InputEventKey
		if key_ev.pressed and not key_ev.echo:
			var idx: int = key_ev.keycode - KEY_1
			if idx >= 0 and idx < _shots.size():
				_apply_shot(idx)
			elif key_ev.keycode == KEY_ESCAPE:
				get_tree().quit()


func _process(delta: float) -> void:
	if _capture_mode or _camera == null:
		return
	var speed: float = 10.0 if Input.is_key_pressed(KEY_SHIFT) else 4.5
	var move := Vector3.ZERO
	if Input.is_key_pressed(KEY_W):
		move -= _camera.global_basis.z
	if Input.is_key_pressed(KEY_S):
		move += _camera.global_basis.z
	if Input.is_key_pressed(KEY_A):
		move -= _camera.global_basis.x
	if Input.is_key_pressed(KEY_D):
		move += _camera.global_basis.x
	if Input.is_key_pressed(KEY_E):
		move += Vector3.UP
	if Input.is_key_pressed(KEY_Q):
		move -= Vector3.UP
	if move.length_squared() > 0.0001:
		_camera.global_position += move.normalized() * speed * delta


# ---------------------------------------------------------------------------
# 1. Analytical Height & Ecology Field (Single Source of Truth for Gym)
# ---------------------------------------------------------------------------

func _sample_height(x: float, z: float) -> float:
	# Glacial hollow basin in the East (+X), overlooking ridge in SW/NW, croft shelf in W
	var tarn_dist: float = Vector2((x - 18.0) / 15.5, (z + 4.0) / 14.5).length()
	var tarn_bowl: float = -1.65 * exp(-tarn_dist * tarn_dist * 1.45)

	# NW / W rocky crag & moorland ridge framing the horizon
	var ridge_sw: float = clampf((-x * 0.11 + z * 0.10 - 0.6), 0.0, 12.0)
	var crag_nw: float = 11.5 * exp(-((x + 26.0) * (x + 26.0) / 360.0 + (z + 24.0) * (z + 24.0) / 280.0))
	var far_hill_n: float = 9.8 * exp(-((x - 4.0) * (x - 4.0) / 520.0 + (z + 38.0) * (z + 38.0) / 240.0))
	var far_hill_ne: float = 8.2 * exp(-((x - 32.0) * (x - 32.0) / 360.0 + (z + 30.0) * (z + 30.0) / 260.0))

	# Gentle organic undulating Highland contours
	var undul: float = (
		sin(x * 0.09 + 0.4) * cos(z * 0.085 - 0.2) * 0.85
		+ sin(x * 0.21 - z * 0.17) * 0.28
		+ cos(x * 0.43 + z * 0.37) * 0.09
	)

	var h: float = 1.35 + tarn_bowl + ridge_sw * 0.62 + crag_nw + far_hill_n + far_hill_ne + undul

	# Flatten sheltered croft yard shelf around (-8.0, -4.0) at y ~ 2.05m
	var croft_d: float = Vector2(x + 8.0, z + 4.0).length()
	var croft_blend: float = 1.0 - smoothstep_f(3.8, 8.8, croft_d)
	h = lerpf(h, 2.05, croft_blend)

	# Flatten calibration alcove at (-30.0, +26.0)
	var cal_d: float = Vector2(x + 30.0, z - 26.0).length()
	var cal_blend: float = 1.0 - smoothstep_f(3.5, 7.5, cal_d)
	h = lerpf(h, 3.6, cal_blend)

	return h


func _sample_normal(x: float, z: float) -> Vector3:
	var eps: float = 0.5
	var hx0: float = _sample_height(x - eps, z)
	var hx1: float = _sample_height(x + eps, z)
	var hz0: float = _sample_height(x, z - eps)
	var hz1: float = _sample_height(x, z + eps)
	return Vector3(hx0 - hx1, 2.0 * eps, hz0 - hz1).normalized()


func _sheep_trail_distance(x: float, z: float) -> float:
	# Curved walkable sheep trail from SW overlook (-8, +14) past croft (-3.5, -2) to promontory (+4.5, 0.0)
	var pts: PackedVector2Array = PackedVector2Array([
		Vector2(-10.0, 16.0),
		Vector2(-6.5, 9.0),
		Vector2(-3.5, 2.5),
		Vector2(-1.0, -1.5),
		Vector2(3.5, -0.5),
		Vector2(7.0, 0.0),
	])
	var min_d: float = 999.0
	var p := Vector2(x, z)
	for i: int in range(pts.size() - 1):
		var a: Vector2 = pts[i]
		var b: Vector2 = pts[i + 1]
		var ab: Vector2 = b - a
		var denom: float = maxf(ab.length_squared(), 0.0001)
		var t: float = clampf((p - a).dot(ab) / denom, 0.0, 1.0)
		var closest: Vector2 = a + ab * t
		min_d = minf(min_d, p.distance_to(closest))
	return min_d


static func smoothstep_f(edge0: float, edge1: float, x: float) -> float:
	var t: float = clampf((x - edge0) / (edge1 - edge0), 0.0, 1.0)
	return t * t * (3.0 - 2.0 * t)


# ---------------------------------------------------------------------------
# 2. WorldEnvironment (AgX, Split-Ambient Sky, SSAO/SSIL, VolumetricFog)
# ---------------------------------------------------------------------------

func _build_environment_and_lights() -> void:
	var sky_mat := ShaderMaterial.new()
	sky_mat.shader = load("res://src/shaders/sky_romantic_overcast.gdshader") as Shader
	var cloud_tex: Texture2D = load("res://assets/textures/sky/atlantic_clouds_noise.png") as Texture2D
	sky_mat.set_shader_parameter(&"cloud_noise", cloud_tex)
	sky_mat.set_shader_parameter(&"zenith_color", Color(0.24, 0.31, 0.38))
	sky_mat.set_shader_parameter(&"horizon_color", Color(0.54, 0.61, 0.66))
	sky_mat.set_shader_parameter(&"ground_bounce_color", Color(0.11, 0.13, 0.11))
	sky_mat.set_shader_parameter(&"cloud_coverage", 0.72)
	sky_mat.set_shader_parameter(&"ambient_boost", 1.05)

	var sky := Sky.new()
	sky.sky_material = sky_mat
	sky.radiance_size = Sky.RADIANCE_SIZE_256

	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_sky_contribution = 1.0
	env.ambient_light_energy = 0.82
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY

	# Film-grade AgX tonemapping (Godot 4.7 native)
	env.tonemap_mode = Environment.TONE_MAPPER_AGX
	env.tonemap_exposure = 1.02

	# Grounded contact & subtle local bounce (SDFGI & VoxelGI strictly OFF)
	env.sdfgi_enabled = false
	env.ssao_enabled = true
	env.ssao_radius = 1.15
	env.ssao_intensity = 1.65
	env.ssao_power = 1.45
	env.ssao_detail = 0.55

	env.ssil_enabled = true
	env.ssil_radius = 3.5
	env.ssil_intensity = 0.52

	# Soft HDR firelight bloom (only triggers above 1.15 HDR — never clips overcast sky)
	env.glow_enabled = true
	env.glow_normalized = true
	env.glow_intensity = 0.55
	env.glow_bloom = 0.08
	env.glow_hdr_threshold = 1.15

	# Depth Fog Curtain (ADR-002 + LESSONS.md: explicit FOG_MODE_DEPTH)
	env.fog_enabled = true
	env.fog_mode = Environment.FOG_MODE_DEPTH
	env.fog_light_color = Color(0.45, 0.52, 0.57)
	env.fog_light_energy = 1.0
	env.fog_depth_begin = 16.0
	env.fog_depth_end = 115.0
	env.fog_depth_curve = 1.15
	env.fog_aerial_perspective = 0.45
	env.fog_sky_affect = 0.38

	# Volumetric Fog for Hearth AreaLight3D mist-slicing
	env.volumetric_fog_enabled = true
	env.volumetric_fog_density = 0.015
	env.volumetric_fog_albedo = Color(0.54, 0.61, 0.66)
	env.volumetric_fog_anisotropy = 0.36
	env.volumetric_fog_length = 95.0
	env.volumetric_fog_temporal_reprojection_enabled = true

	# Subtle cohesive Romantic color adjustment
	env.adjustment_enabled = true
	env.adjustment_contrast = 1.06
	env.adjustment_saturation = 0.94

	_world_env = WorldEnvironment.new()
	_world_env.name = "WorldEnvironment"
	_world_env.environment = env
	add_child(_world_env)

	# Overcast North Atlantic key light (low-mid WNW elevation, soft shadows)
	var sun := DirectionalLight3D.new()
	sun.name = "OvercastKeyLight"
	sun.rotation_degrees = Vector3(-28.0, -42.0, 0.0)
	sun.light_color = Color(0.82, 0.88, 0.94)
	sun.light_energy = 1.55
	sun.light_volumetric_fog_energy = 0.65
	sun.shadow_enabled = true
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
	sun.directional_shadow_max_distance = 90.0
	sun.directional_shadow_fade_start = 0.78
	sun.shadow_blur = 2.2
	sun.shadow_bias = 0.06
	add_child(sun)

	# Localized low-lying bog mist FogVolume over the tarn basin
	var bog_fog := FogVolume.new()
	bog_fog.name = "TarnMistVolume"
	bog_fog.position = Vector3(16.0, 1.35, -3.0)
	bog_fog.size = Vector3(38.0, 3.2, 34.0)
	var fog_mat := FogMaterial.new()
	fog_mat.density = 0.048
	fog_mat.albedo = Color(0.56, 0.64, 0.69)
	fog_mat.edge_fade = 0.42
	bog_fog.material = fog_mat
	add_child(bog_fog)


# ---------------------------------------------------------------------------
# 3. Terrain3D v1.1 Height-Blended CC0 PBR Terrain
# ---------------------------------------------------------------------------

func _build_terrain3d() -> void:
	_terrain = Terrain3D.new()
	_terrain.name = "Terrain3D"
	_terrain.region_size = Terrain3D.SIZE_256
	_terrain.vertex_spacing = TERRAIN_SPACING
	_terrain.mesh_lods = 5
	_terrain.mesh_size = 48
	_terrain.collision_mode = Terrain3D.COLLISION_DISABLED
	add_child(_terrain)

	# Register 4 real CC0 Poly Haven PBR texture packs (albedo_height + normal_roughness)
	var assets := Terrain3DAssets.new()
	var tex_specs: Array[Dictionary] = [
		{
			"name": "HeatherMoss",
			"dir": "res://assets/textures/pbr/heather_moss",
			"color": Color(0.58, 0.64, 0.56),
			"uv_scale": 0.24,
			"normal_depth": 1.05,
			"roughness": 0.10,
		},
		{
			"name": "DryBasalt",
			"dir": "res://assets/textures/pbr/dry_basalt",
			"color": Color(0.68, 0.72, 0.77),
			"uv_scale": 0.18,
			"normal_depth": 1.25,
			"roughness": 0.0,
		},
		{
			"name": "WetPeat",
			"dir": "res://assets/textures/pbr/wet_peat",
			"color": Color(0.46, 0.43, 0.40),
			"uv_scale": 0.28,
			"normal_depth": 1.0,
			"roughness": -0.35,
		},
		{
			"name": "WeatheredTrail",
			"dir": "res://assets/textures/pbr/weathered_stone",
			"color": Color(0.92, 0.89, 0.82),
			"uv_scale": 0.32,
			"normal_depth": 0.95,
			"roughness": 0.05,
		},
	]
	for idx: int in range(tex_specs.size()):
		var spec: Dictionary = tex_specs[idx]
		var ta := Terrain3DTextureAsset.new()
		ta.name = str(spec["name"])
		ta.albedo_color = spec["color"] as Color
		ta.albedo_texture = load(str(spec["dir"]) + "/albedo_height.png") as Texture2D
		ta.normal_texture = load(str(spec["dir"]) + "/normal_roughness.png") as Texture2D
		ta.uv_scale = float(spec["uv_scale"])
		ta.normal_depth = float(spec["normal_depth"])
		ta.ao_strength = 0.75
		ta.roughness = float(spec["roughness"])
		ta.detiling_rotation = 0.28
		ta.detiling_shift = 0.35
		assets.set_texture_asset(idx, ta)

	_terrain.assets = assets

	var mat := Terrain3DMaterial.new()
	mat.world_background = Terrain3DMaterial.NONE
	mat.auto_shader_enabled = true
	mat.dual_scaling_enabled = true
	mat.macro_variation_enabled = true
	mat.projection_enabled = true
	mat.set_shader_param(&"auto_slope", 1.15)
	mat.set_shader_param(&"auto_height_reduction", 0.05)
	mat.set_shader_param(&"macro_variation1", Color(0.76, 0.80, 0.78))
	mat.set_shader_param(&"macro_variation2", Color(0.86, 0.84, 0.78))
	mat.set_shader_param(&"blend_sharpness", 0.85)
	_terrain.material = mat

	# Populate a 256x256 height + control + color map covering [-64..+64] in X and Z
	var height_img: Image = Image.create_empty(TERRAIN_GRID, TERRAIN_GRID, false, Image.FORMAT_RF)
	var color_img: Image = Image.create_empty(TERRAIN_GRID, TERRAIN_GRID, false, Image.FORMAT_RGBA8)

	for iz: int in range(TERRAIN_GRID):
		var wz: float = TERRAIN_ORIGIN_XZ.y + float(iz) * TERRAIN_SPACING
		for ix: int in range(TERRAIN_GRID):
			var wx: float = TERRAIN_ORIGIN_XZ.x + float(ix) * TERRAIN_SPACING
			var h: float = _sample_height(wx, wz)
			height_img.set_pixel(ix, iz, Color(h, 0.0, 0.0, 1.0))

			# Subtle macro color variation: dark wet peat near water, slightly brighter walkable trail
			var trail_d: float = _sheep_trail_distance(wx, wz)
			var trail_w: float = 1.0 - smoothstep_f(0.85, 2.1, trail_d)
			var wet_w: float = 1.0 - smoothstep_f(WATER_LEVEL - 0.1, WATER_LEVEL + 0.85, h)
			var base_c := Color(0.88, 0.90, 0.87, 0.55)
			base_c = base_c.lerp(Color(0.55, 0.53, 0.52, 0.25), wet_w)
			base_c = base_c.lerp(Color(1.0, 0.98, 0.93, 0.65), trail_w * (1.0 - wet_w))
			color_img.set_pixel(ix, iz, base_c)

	var imported: Array[Image] = []
	imported.resize(Terrain3DRegion.TYPE_MAX)
	imported[Terrain3DRegion.TYPE_HEIGHT] = height_img
	imported[Terrain3DRegion.TYPE_COLOR] = color_img

	var data: Terrain3DData = _terrain.data
	data.import_images(imported, Vector3(TERRAIN_ORIGIN_XZ.x, 0.0, TERRAIN_ORIGIN_XZ.y), 0.0, 1.0)

	# Paint ecological texture splat IDs (0=HeatherMoss, 1=DryBasalt, 2=WetPeat, 3=WeatheredTrail)
	for iz: int in range(TERRAIN_GRID):
		var wz: float = TERRAIN_ORIGIN_XZ.y + float(iz) * TERRAIN_SPACING
		for ix: int in range(TERRAIN_GRID):
			var wx: float = TERRAIN_ORIGIN_XZ.x + float(ix) * TERRAIN_SPACING
			var pos := Vector3(wx, 0.0, wz)
			var h: float = _sample_height(wx, wz)
			var n: Vector3 = _sample_normal(wx, wz)
			var slope_deg: float = rad_to_deg(acos(clampf(n.y, -1.0, 1.0)))
			var trail_d: float = _sheep_trail_distance(wx, wz)

			if slope_deg > 26.0:
				data.set_control_auto(pos, false)
				data.set_control_base_id(pos, 1)
				data.set_control_overlay_id(pos, 0)
				data.set_control_blend(pos, clampf((36.0 - slope_deg) / 14.0, 0.0, 0.5))
			elif h < WATER_LEVEL + 0.72:
				data.set_control_auto(pos, false)
				data.set_control_base_id(pos, 2)
				data.set_control_overlay_id(pos, 0)
				data.set_control_blend(pos, smoothstep_f(WATER_LEVEL + 0.12, WATER_LEVEL + 0.72, h))
			elif trail_d < 2.2:
				data.set_control_auto(pos, false)
				data.set_control_base_id(pos, 0)
				data.set_control_overlay_id(pos, 3)
				data.set_control_blend(pos, 1.0 - smoothstep_f(0.75, 2.2, trail_d))
			else:
				data.set_control_auto(pos, true)

	data.update_maps(Terrain3DRegion.TYPE_MAX, true, false)


# ---------------------------------------------------------------------------
# 4. Dark Peat Tarn Pool Water
# ---------------------------------------------------------------------------

func _build_peat_tarn_water() -> void:
	var plane := PlaneMesh.new()
	plane.size = Vector2(46.0, 44.0)
	plane.subdivide_width = 12
	plane.subdivide_depth = 12

	var mat := ShaderMaterial.new()
	mat.shader = load("res://src/shaders/peat_pool_water.gdshader") as Shader
	mat.set_shader_parameter(&"ripple_normal", load("res://assets/textures/water/ripple_normal.png") as Texture2D)
	mat.set_shader_parameter(&"peat_water_color", Color(0.022, 0.036, 0.048))
	mat.set_shader_parameter(&"sky_reflect_color", Color(0.46, 0.54, 0.60))

	var mi := MeshInstance3D.new()
	mi.name = "PeatTarnWater"
	mi.mesh = plane
	mi.material_override = mat
	mi.position = Vector3(18.0, WATER_LEVEL, -4.0)
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(mi)


# ---------------------------------------------------------------------------
# 5. Sculpted Basalt Promontory (+0.65m / +1.65m Lichen Mantle Seam) & Boulders
# ---------------------------------------------------------------------------

func _create_basalt_material(lichen_strength: float = 0.60, rock_brightness: float = 0.92) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = load("res://src/shaders/basalt_triplanar.gdshader") as Shader
	mat.set_shader_parameter(&"rock_albedo_height", load("res://assets/textures/pbr/dry_basalt/albedo_height.png") as Texture2D)
	mat.set_shader_parameter(&"rock_normal_rough", load("res://assets/textures/pbr/dry_basalt/normal_roughness.png") as Texture2D)
	mat.set_shader_parameter(&"moss_albedo_height", load("res://assets/textures/pbr/heather_moss/albedo_height.png") as Texture2D)
	mat.set_shader_parameter(&"moss_normal_rough", load("res://assets/textures/pbr/heather_moss/normal_roughness.png") as Texture2D)
	mat.set_shader_parameter(&"uv_scale", 0.36)
	mat.set_shader_parameter(&"rock_brightness", rock_brightness)
	mat.set_shader_parameter(&"lichen_strength", lichen_strength)
	mat.set_shader_parameter(&"wet_band_height", 0.42)
	return mat


func _build_basalt_promontory_and_rocks() -> void:
	var root := Node3D.new()
	root.name = "BasaltPromontoryAndRocks"
	add_child(root)

	var basalt_mat: ShaderMaterial = _create_basalt_material(0.68, 0.94)

	# Two-tier basalt promontory jutting into the peat tarn at (X +8..+11.5, Z -1..+1)
	# Tier 1: Lower flooded/splashed rim (+0.52m top, wet dark shoreline band)
	var lower_slab := MeshInstance3D.new()
	lower_slab.name = "LowerBasaltRim"
	lower_slab.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(2.8, 0.95, 2.3), 14, 101, 0.85)
	lower_slab.material_override = basalt_mat
	lower_slab.position = Vector3(10.2, -0.30, -0.4)
	root.add_child(lower_slab)

	# Tier 2: Upper Dry Shelf (+1.65m top, crisp +25% pale sea-lichen Mantle seam)
	var upper_slab := MeshInstance3D.new()
	upper_slab.name = "UpperDryBasaltShelf"
	upper_slab.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(2.7, 1.35, 2.5), 14, 202, 0.88)
	upper_slab.material_override = basalt_mat
	upper_slab.position = Vector3(6.8, 0.38, -0.2)
	root.add_child(upper_slab)

	# Flanking stepped Mantle lip stone bridging shelf to shoreline
	var step_stone := MeshInstance3D.new()
	step_stone.name = "BasaltStepShoulder"
	step_stone.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(1.65, 0.95, 1.45), 12, 303, 0.72)
	step_stone.material_override = basalt_mat
	step_stone.position = Vector3(8.5, 0.12, 1.6)
	root.add_child(step_stone)

	# Sculpted hero boulders sunk 25-35% into ridge, tarn shore, and croft hollow
	var boulder_specs: Array[Dictionary] = [
		{"pos": Vector2(4.2, 2.8), "ext": Vector3(1.4, 0.95, 1.2), "rot": 0.4, "seed": 11},
		{"pos": Vector2(5.5, -3.2), "ext": Vector3(1.8, 1.15, 1.3), "rot": 1.1, "seed": 12},
		{"pos": Vector2(11.8, -4.6), "ext": Vector3(1.5, 0.90, 1.1), "rot": 2.2, "seed": 13},
		{"pos": Vector2(-2.0, 5.2), "ext": Vector3(1.3, 0.78, 1.0), "rot": 0.7, "seed": 14},
		{"pos": Vector2(-12.5, 4.5), "ext": Vector3(2.1, 1.35, 1.7), "rot": 1.8, "seed": 15},
		{"pos": Vector2(-16.0, -9.5), "ext": Vector3(2.6, 1.75, 2.0), "rot": 0.2, "seed": 16},
		{"pos": Vector2(-2.5, -10.5), "ext": Vector3(2.2, 1.45, 1.6), "rot": 2.6, "seed": 17},
		{"pos": Vector2(9.5, 6.2), "ext": Vector3(1.6, 0.85, 1.2), "rot": 1.5, "seed": 18},
		{"pos": Vector2(-14.0, 11.5), "ext": Vector3(1.9, 1.1, 1.5), "rot": 0.9, "seed": 19},
		{"pos": Vector2(2.2, -16.0), "ext": Vector3(3.0, 1.9, 2.2), "rot": 2.0, "seed": 20},
	]
	for idx: int in range(boulder_specs.size()):
		var spec: Dictionary = boulder_specs[idx]
		var p2: Vector2 = spec["pos"] as Vector2
		var ext: Vector3 = spec["ext"] as Vector3
		var y: float = _sample_height(p2.x, p2.y)
		var b := MeshInstance3D.new()
		b.name = "BasaltBoulder_%02d" % idx
		b.mesh = OrganicMeshKit.create_sculpted_rock_mesh(ext, 10, int(spec["seed"]), 0.22)
		b.material_override = basalt_mat
		b.position = Vector3(p2.x, y - ext.y * 0.28, p2.y)
		b.rotation.y = float(spec["rot"])
		root.add_child(b)

	# Pale quartz White-Stone Perimeter markers separating sheep turf from wet bog margin
	var quartz_mat := StandardMaterial3D.new()
	quartz_mat.albedo_texture = load("res://assets/textures/pbr/dry_basalt/raw/albedo.png") as Texture2D
	quartz_mat.normal_enabled = true
	quartz_mat.normal_texture = load("res://assets/textures/pbr/dry_basalt/raw/normal_gl.png") as Texture2D
	quartz_mat.albedo_color = Color(0.84, 0.82, 0.76)
	quartz_mat.roughness = 0.88

	var white_stone_pts: PackedVector2Array = PackedVector2Array([
		Vector2(2.8, -5.8),
		Vector2(3.6, -2.8),
		Vector2(3.8, 1.9),
		Vector2(4.9, 5.1),
		Vector2(6.8, 7.9),
	])
	for idx: int in range(white_stone_pts.size()):
		var wp: Vector2 = white_stone_pts[idx]
		var wy: float = _sample_height(wp.x, wp.y)
		var ws := MeshInstance3D.new()
		ws.name = "WhiteBoundaryStone_%02d" % idx
		ws.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(0.42, 0.52, 0.36), 8, 500 + idx, 0.15)
		ws.material_override = quartz_mat
		ws.position = Vector3(wp.x, wy + 0.18, wp.y)
		ws.rotation.y = float(idx) * 1.1
		root.add_child(ws)


# ---------------------------------------------------------------------------
# 6. Old Mairi's Stone Croft Hearth Corner (2500K AreaLight3D Slicing Mist)
# ---------------------------------------------------------------------------

func _build_croft_hearth_corner() -> void:
	var croft := Node3D.new()
	croft.name = "CroftHearthCorner"
	var base_y: float = _sample_height(-8.0, -4.0)
	croft.position = Vector3(-8.0, base_y, -4.0)
	croft.rotation_degrees = Vector3(0.0, 22.0, 0.0)
	add_child(croft)

	# Weathered CC0 dry-stone masonry material (triplanar via basalt shader with weathered_stone pack!)
	var wall_mat := ShaderMaterial.new()
	wall_mat.shader = load("res://src/shaders/basalt_triplanar.gdshader") as Shader
	wall_mat.set_shader_parameter(&"rock_albedo_height", load("res://assets/textures/pbr/weathered_stone/albedo_height.png") as Texture2D)
	wall_mat.set_shader_parameter(&"rock_normal_rough", load("res://assets/textures/pbr/weathered_stone/normal_roughness.png") as Texture2D)
	wall_mat.set_shader_parameter(&"moss_albedo_height", load("res://assets/textures/pbr/heather_moss/albedo_height.png") as Texture2D)
	wall_mat.set_shader_parameter(&"moss_normal_rough", load("res://assets/textures/pbr/heather_moss/normal_roughness.png") as Texture2D)
	wall_mat.set_shader_parameter(&"uv_scale", 0.45)
	wall_mat.set_shader_parameter(&"rock_brightness", 0.85)
	wall_mat.set_shader_parameter(&"rock_tint", Color(0.92, 0.88, 0.82))
	wall_mat.set_shader_parameter(&"moss_threshold", 0.66)
	wall_mat.set_shader_parameter(&"lichen_strength", 0.35)
	wall_mat.set_shader_parameter(&"local_water_override", -100.0)

	var timber_mat := StandardMaterial3D.new()
	timber_mat.albedo_texture = load("res://assets/textures/pbr/wet_peat/raw/albedo.png") as Texture2D
	timber_mat.normal_enabled = true
	timber_mat.normal_texture = load("res://assets/textures/pbr/wet_peat/raw/normal_gl.png") as Texture2D
	timber_mat.albedo_color = Color(0.32, 0.22, 0.16)
	timber_mat.roughness = 0.86

	# Croft cottage shell (thick stone walls, recessed amber window & open hearth doorway facing ESE)
	var wall_parts: Array[Dictionary] = [
		{"name": "BackWall", "size": Vector3(5.6, 3.1, 0.65), "pos": Vector3(0.0, 1.45, -2.1)},
		{"name": "SideWallWest", "size": Vector3(0.65, 3.1, 4.4), "pos": Vector3(-2.5, 1.45, 0.0)},
		{"name": "FrontLeftPillar", "size": Vector3(1.8, 3.1, 0.65), "pos": Vector3(-1.85, 1.45, 2.0)},
		{"name": "FrontRightPillar", "size": Vector3(2.2, 3.1, 0.65), "pos": Vector3(1.65, 1.45, 2.0)},
		{"name": "DoorLintelStone", "size": Vector3(1.6, 0.95, 0.68), "pos": Vector3(-0.2, 2.55, 2.0)},
		{"name": "EastWallLower", "size": Vector3(0.65, 1.1, 4.4), "pos": Vector3(2.5, 0.45, 0.0)},
		{"name": "EastWallUpper", "size": Vector3(0.65, 1.1, 4.4), "pos": Vector3(2.5, 2.55, 0.0)},
		{"name": "EastWallPostN", "size": Vector3(0.65, 1.2, 1.4), "pos": Vector3(2.5, 1.5, -1.5)},
		{"name": "EastWallPostS", "size": Vector3(0.65, 1.2, 1.4), "pos": Vector3(2.5, 1.5, 1.5)},
		{"name": "ChimneyStack", "size": Vector3(1.15, 2.2, 1.15), "pos": Vector3(-2.35, 3.7, -0.4)},
		{"name": "HearthStoneFloor", "size": Vector3(5.6, 0.35, 4.8), "pos": Vector3(0.0, -0.08, 0.0)},
	]
	for wp: Dictionary in wall_parts:
		var b := BoxMesh.new()
		b.size = wp["size"] as Vector3
		var mi := MeshInstance3D.new()
		mi.name = str(wp["name"])
		mi.mesh = b
		mi.material_override = wall_mat
		mi.position = wp["pos"] as Vector3
		croft.add_child(mi)

	# Pitched weathered turf-and-thatch roof slabs
	var roof_mat := ShaderMaterial.new()
	roof_mat.shader = load("res://src/shaders/basalt_triplanar.gdshader") as Shader
	roof_mat.set_shader_parameter(&"rock_albedo_height", load("res://assets/textures/pbr/heather_moss/albedo_height.png") as Texture2D)
	roof_mat.set_shader_parameter(&"rock_normal_rough", load("res://assets/textures/pbr/heather_moss/normal_roughness.png") as Texture2D)
	roof_mat.set_shader_parameter(&"moss_albedo_height", load("res://assets/textures/pbr/heather_moss/albedo_height.png") as Texture2D)
	roof_mat.set_shader_parameter(&"moss_normal_rough", load("res://assets/textures/pbr/heather_moss/normal_roughness.png") as Texture2D)
	roof_mat.set_shader_parameter(&"uv_scale", 0.55)
	roof_mat.set_shader_parameter(&"rock_brightness", 0.62)
	roof_mat.set_shader_parameter(&"rock_tint", Color(0.75, 0.72, 0.62))
	roof_mat.set_shader_parameter(&"lichen_strength", 0.15)
	roof_mat.set_shader_parameter(&"local_water_override", -100.0)

	for side_sign: float in [-1.0, 1.0]:
		var rbox := BoxMesh.new()
		rbox.size = Vector3(6.4, 0.32, 3.1)
		var rmi := MeshInstance3D.new()
		rmi.name = "RoofSlope_%d" % int(side_sign)
		rmi.mesh = rbox
		rmi.material_override = roof_mat
		rmi.position = Vector3(0.0, 3.45, side_sign * 1.15)
		rmi.rotation_degrees = Vector3(side_sign * 27.0, 0.0, 0.0)
		croft.add_child(rmi)

	# Heavy timber lintel beam over doorway & window sill
	var lintel_box := BoxMesh.new()
	lintel_box.size = Vector3(1.75, 0.20, 0.76)
	var lintel := MeshInstance3D.new()
	lintel.name = "TimberDoorLintel"
	lintel.mesh = lintel_box
	lintel.material_override = timber_mat
	lintel.position = Vector3(-0.2, 2.08, 2.0)
	croft.add_child(lintel)

	# Glowing peat-ember hearth bed inside the west fireplace
	var ember_mat := StandardMaterial3D.new()
	ember_mat.albedo_color = Color(0.25, 0.08, 0.02)
	ember_mat.emission_enabled = true
	ember_mat.emission = Color(1.0, 0.45, 0.10)
	ember_mat.emission_energy_multiplier = 3.8
	ember_mat.roughness = 0.9

	var ember_mesh := OrganicMeshKit.create_sculpted_rock_mesh(Vector3(0.55, 0.22, 0.65), 8, 777, 0.3)
	var embers := MeshInstance3D.new()
	embers.name = "PeatEmberBed"
	embers.mesh = ember_mesh
	embers.material_override = ember_mat
	embers.position = Vector3(-1.75, 0.20, -0.4)
	croft.add_child(embers)

	# Glowing amber leaded cottage window pane (HDR beacon visible across 100m mist)
	var win_mat := StandardMaterial3D.new()
	win_mat.albedo_color = Color(1.0, 0.68, 0.30)
	win_mat.emission_enabled = true
	win_mat.emission = Color(1.0, 0.62, 0.22)
	win_mat.emission_energy_multiplier = 2.6
	win_mat.roughness = 0.25

	var win_mesh := BoxMesh.new()
	win_mesh.size = Vector3(0.12, 0.95, 1.25)
	var window_pane := MeshInstance3D.new()
	window_pane.name = "AmberWindowGlow"
	window_pane.mesh = win_mesh
	window_pane.material_override = win_mat
	window_pane.position = Vector3(2.48, 1.5, 0.0)
	croft.add_child(window_pane)

	# Godot 4.7 Native AreaLight3D — Warm 2500K Hearth Light slicing out of doorway & window into mist!
	var door_area := AreaLight3D.new()
	door_area.name = "HearthDoorAreaLight"
	door_area.position = Vector3(-0.2, 1.35, 1.75)
	door_area.rotation_degrees = Vector3(-12.0, 180.0, 0.0)
	door_area.area_size = Vector2(1.15, 1.75)
	door_area.light_color = Color(1.0, 0.62, 0.25)
	door_area.light_energy = 7.5
	door_area.light_volumetric_fog_energy = 5.5
	door_area.max_distance = 16.0
	door_area.shadow_enabled = true
	croft.add_child(door_area)

	var win_area := AreaLight3D.new()
	win_area.name = "CroftWindowAreaLight"
	win_area.position = Vector3(2.85, 1.50, 0.0)
	win_area.rotation_degrees = Vector3(-8.0, -90.0, 0.0)
	win_area.area_size = Vector2(1.2, 0.9)
	win_area.light_color = Color(1.0, 0.65, 0.28)
	win_area.light_energy = 6.2
	win_area.light_volumetric_fog_energy = 5.0
	win_area.max_distance = 14.0
	win_area.shadow_enabled = false
	croft.add_child(win_area)

	# Warm interior hearth fill OmniLight3D for intimate stone chiaroscuro
	var fire_fill := OmniLight3D.new()
	fire_fill.name = "InteriorFireFill"
	fire_fill.position = Vector3(-1.25, 0.95, -0.3)
	fire_fill.light_color = Color(1.0, 0.56, 0.20)
	fire_fill.light_energy = 4.2
	fire_fill.light_volumetric_fog_energy = 2.8
	fire_fill.omni_range = 8.5
	fire_fill.shadow_enabled = true
	croft.add_child(fire_fill)


# ---------------------------------------------------------------------------
# 7. Dense Wind-Bent MultiMesh Foliage & Caledonian Scots Pines (Layers 3-5)
# ---------------------------------------------------------------------------

func _create_foliage_material(
	albedo_path: String,
	normal_path: String,
	tint_base: Color,
	tint_tip: Color,
	wind_strength: float
) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = load("res://src/shaders/foliage_romantic.gdshader") as Shader
	mat.set_shader_parameter(&"albedo_tex", load(albedo_path) as Texture2D)
	mat.set_shader_parameter(&"normal_tex", load(normal_path) as Texture2D)
	mat.set_shader_parameter(&"tint_base", tint_base)
	mat.set_shader_parameter(&"tint_tip", tint_tip)
	mat.set_shader_parameter(&"normal_up_blend", 0.65)
	mat.set_shader_parameter(&"root_ao_strength", 0.48)
	mat.set_shader_parameter(&"backlight_strength", 0.42)
	mat.set_shader_parameter(&"roughness_val", 0.84)
	mat.set_shader_parameter(&"wind_strength", wind_strength)
	return mat


func _build_ecological_foliage_and_pines() -> void:
	var eco_root := Node3D.new()
	eco_root.name = "EcologicalFoliageAndPines"
	add_child(eco_root)

	var rng := RandomNumberGenerator.new()
	rng.seed = 20261214

	# --- Layer 3: Highland Heather & Sedge Grass MultiMesh (~2,800 ecological clusters) ---
	var heather_transforms: Array[Transform3D] = []
	var heather_colors: Array[Color] = []
	for _i: int in range(6200):
		var wx: float = rng.randf_range(-38.0, 32.0)
		var wz: float = rng.randf_range(-34.0, 32.0)
		# Keep calibration alcove & croft interior clear
		if Vector2(wx + 8.0, wz + 4.0).length() < 4.5:
			continue
		if Vector2(wx + 30.0, wz - 26.0).length() < 5.2:
			continue
		if _sheep_trail_distance(wx, wz) < 1.25:
			continue
		var h: float = _sample_height(wx, wz)
		if h < WATER_LEVEL + 0.35 or h > 10.5:
			continue
		var n: Vector3 = _sample_normal(wx, wz)
		if n.y < 0.80:
			continue
		# Clump ecologically via harmonic patch density
		var clump: float = sin(wx * 0.24 + 0.8) * cos(wz * 0.21 - 0.5) + sin((wx + wz) * 0.37) * 0.5
		if clump < -0.35 and rng.randf() < 0.72:
			continue

		var sc_xz: float = rng.randf_range(0.68, 1.38)
		var sc_y: float = rng.randf_range(0.62, 1.32)
		var yaw: float = rng.randf_range(0.0, TAU)
		var b := Basis(Vector3.UP, yaw)
		# Subtle WNW -> ESE wind lean
		b = Basis(Vector3(-0.52, 0.0, 0.85).normalized(), rng.randf_range(0.04, 0.14)) * b
		b = b.scaled(Vector3(sc_xz, sc_y, sc_xz))
		heather_transforms.append(Transform3D(b, Vector3(wx, h - 0.04, wz)))

		var shade: float = rng.randf_range(0.72, 1.06)
		heather_colors.append(Color(shade, shade, shade, 1.0))
		if heather_transforms.size() >= 2800:
			break

	var heather_mm := MultiMesh.new()
	heather_mm.transform_format = MultiMesh.TRANSFORM_3D
	heather_mm.use_colors = true
	heather_mm.mesh = OrganicMeshKit.create_foliage_tuft_mesh(0.95, 0.68, 3, 16.0)
	heather_mm.instance_count = heather_transforms.size()
	for idx: int in range(heather_transforms.size()):
		heather_mm.set_instance_transform(idx, heather_transforms[idx])
		heather_mm.set_instance_color(idx, heather_colors[idx])

	var heather_mmi := MultiMeshInstance3D.new()
	heather_mmi.name = "HeatherSedgeMultiMesh"
	heather_mmi.multimesh = heather_mm
	heather_mmi.material_override = _create_foliage_material(
		"res://assets/textures/foliage/heather_sedge_albedo.png",
		"res://assets/textures/foliage/heather_sedge_normal.png",
		Color(0.54, 0.58, 0.50),
		Color(0.98, 0.94, 0.92),
		0.14
	)
	heather_mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	heather_mmi.visibility_range_end = 56.0
	heather_mmi.visibility_range_end_margin = 8.0
	eco_root.add_child(heather_mmi)

	# --- Layer 4: Bog Reeds & Bracken Ferns MultiMesh (Mire Margin & Damp Rock Seams) ---
	var reed_transforms: Array[Transform3D] = []
	var reed_colors: Array[Color] = []
	for _i: int in range(4800):
		var wx: float = rng.randf_range(-16.0, 32.0)
		var wz: float = rng.randf_range(-22.0, 18.0)
		if _sheep_trail_distance(wx, wz) < 1.35:
			continue
		if Vector2(wx - 8.5, wz).length() < 3.6:
			continue # Keep dry basalt promontory landing clean
		var h: float = _sample_height(wx, wz)
		if h < WATER_LEVEL - 0.14 or h > WATER_LEVEL + 1.05:
			continue
		var sc: float = rng.randf_range(0.75, 1.42)
		var yaw: float = rng.randf_range(0.0, TAU)
		var b := Basis(Vector3.UP, yaw).scaled(Vector3(sc, sc * rng.randf_range(0.9, 1.25), sc))
		reed_transforms.append(Transform3D(b, Vector3(wx, h - 0.06, wz)))
		var sh: float = rng.randf_range(0.74, 1.05)
		reed_colors.append(Color(sh, sh, sh, 1.0))
		if reed_transforms.size() >= 950:
			break

	var reed_mm := MultiMesh.new()
	reed_mm.transform_format = MultiMesh.TRANSFORM_3D
	reed_mm.use_colors = true
	reed_mm.mesh = OrganicMeshKit.create_foliage_tuft_mesh(1.15, 1.22, 3, 12.0)
	reed_mm.instance_count = reed_transforms.size()
	for idx: int in range(reed_transforms.size()):
		reed_mm.set_instance_transform(idx, reed_transforms[idx])
		reed_mm.set_instance_color(idx, reed_colors[idx])

	var reed_mmi := MultiMeshInstance3D.new()
	reed_mmi.name = "BogReedsMultiMesh"
	reed_mmi.multimesh = reed_mm
	reed_mmi.material_override = _create_foliage_material(
		"res://assets/textures/foliage/bog_reeds_albedo.png",
		"res://assets/textures/foliage/bog_reeds_normal.png",
		Color(0.48, 0.54, 0.44),
		Color(0.96, 0.92, 0.80),
		0.18
	)
	reed_mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	reed_mmi.visibility_range_end = 70.0
	reed_mmi.visibility_range_end_margin = 10.0
	eco_root.add_child(reed_mmi)

	# --- Layer 5: Gnarled Leeward Caledonian Scots Pines (>= 2.8m clean lower trunk) ---
	var bark_mat := StandardMaterial3D.new()
	bark_mat.albedo_texture = load("res://assets/textures/pbr/dry_basalt/raw/albedo.png") as Texture2D
	bark_mat.normal_enabled = true
	bark_mat.normal_texture = load("res://assets/textures/pbr/dry_basalt/raw/normal_gl.png") as Texture2D
	bark_mat.albedo_color = Color(0.56, 0.34, 0.24)
	bark_mat.roughness = 0.88
	bark_mat.uv1_scale = Vector3(2.0, 5.0, 2.0)

	var pine_canopy_mat: ShaderMaterial = _create_foliage_material(
		"res://assets/textures/foliage/scots_pine_bough_albedo.png",
		"res://assets/textures/foliage/scots_pine_bough_normal.png",
		Color(0.45, 0.56, 0.48),
		Color(0.86, 0.94, 0.88),
		0.09
	)
	pine_canopy_mat.set_shader_parameter(&"normal_up_blend", 0.52)
	pine_canopy_mat.set_shader_parameter(&"root_ao_strength", 0.25)

	var canopy_mesh: ArrayMesh = OrganicMeshKit.create_pine_canopy_cluster_mesh(2.65)
	var pine_specs: Array[Dictionary] = [
		{"pos": Vector2(-13.5, -6.5), "h": 8.4, "lean": 1.15, "seed": 801},
		{"pos": Vector2(-11.2, -11.5), "h": 9.2, "lean": 1.35, "seed": 802},
		{"pos": Vector2(-17.0, -1.8), "h": 7.6, "lean": 1.05, "seed": 803},
		{"pos": Vector2(-15.5, 4.2), "h": 8.8, "lean": 1.25, "seed": 804},
		{"pos": Vector2(-5.5, -13.0), "h": 7.9, "lean": 1.10, "seed": 805},
		{"pos": Vector2(-19.5, -14.0), "h": 10.2, "lean": 1.45, "seed": 806},
		{"pos": Vector2(-1.5, -16.5), "h": 8.6, "lean": 1.20, "seed": 807},
		{"pos": Vector2(-13.8, 13.5), "h": 7.2, "lean": 1.15, "seed": 808},
	]
	for idx: int in range(pine_specs.size()):
		var ps: Dictionary = pine_specs[idx]
		var p2: Vector2 = ps["pos"] as Vector2
		var py: float = _sample_height(p2.x, p2.y)
		var ph: float = float(ps["h"])
		var plean: float = float(ps["lean"])

		var tree := Node3D.new()
		tree.name = "ScotsPine_%02d" % idx
		tree.position = Vector3(p2.x, py, p2.y)
		eco_root.add_child(tree)

		var trunk := MeshInstance3D.new()
		trunk.mesh = OrganicMeshKit.create_gnarled_trunk_mesh(ph, 0.30, 0.08, Vector2(0.85, 0.52), plean, int(ps["seed"]))
		trunk.material_override = bark_mat
		tree.add_child(trunk)

		# Layered windswept Scots pine crown clusters (kept above >= 3.4m)
		var crown_offsets: Array[Vector3] = [
			Vector3(plean * 0.92, ph * 0.94, plean * 0.56),
			Vector3(plean * 0.72 + 1.1, ph * 0.78, plean * 0.42 + 0.65),
			Vector3(plean * 0.68 - 0.95, ph * 0.82, plean * 0.45 - 0.75),
			Vector3(plean * 0.82 + 0.45, ph * 0.68, plean * 0.52 - 0.95),
		]
		var crown_scales: PackedFloat32Array = [1.22, 1.05, 0.98, 0.92]
		for c_idx: int in range(crown_offsets.size()):
			var crown := MeshInstance3D.new()
			crown.mesh = canopy_mesh
			crown.material_override = pine_canopy_mat
			crown.position = crown_offsets[c_idx]
			crown.rotation.y = float(idx * 3 + c_idx) * 1.15
			crown.scale = Vector3.ONE * crown_scales[c_idx]
			tree.add_child(crown)


# ---------------------------------------------------------------------------
# 8. Neutral Calibration Spheres Alcove (Visible ONLY in Shot 5)
# ---------------------------------------------------------------------------

func _build_calibration_spheres() -> void:
	_calibration_rig = Node3D.new()
	_calibration_rig.name = "CalibrationSpheresAlcove"
	var cy: float = _sample_height(-30.0, 26.0)
	_calibration_rig.position = Vector3(-30.0, cy, 26.0)
	_calibration_rig.visible = false
	add_child(_calibration_rig)

	var sphere_mesh := SphereMesh.new()
	sphere_mesh.radius = 0.48
	sphere_mesh.height = 0.96
	sphere_mesh.radial_segments = 32
	sphere_mesh.rings = 24

	# 1. 18% Middle Grey Matte Reference (AgX Exposure Check)
	var m_grey := StandardMaterial3D.new()
	m_grey.albedo_color = Color(0.18, 0.18, 0.18)
	m_grey.roughness = 0.90
	m_grey.metallic = 0.0

	# 2. Dry Rough Basalt PBR Reference
	var m_basalt := StandardMaterial3D.new()
	m_basalt.albedo_texture = load("res://assets/textures/pbr/dry_basalt/raw/albedo.png") as Texture2D
	m_basalt.normal_enabled = true
	m_basalt.normal_texture = load("res://assets/textures/pbr/dry_basalt/raw/normal_gl.png") as Texture2D
	m_basalt.roughness_texture = load("res://assets/textures/pbr/dry_basalt/raw/roughness.png") as Texture2D
	m_basalt.roughness = 1.0

	# 3. Wet Slick Basalt Reference (roughness 0.15)
	var m_wet := StandardMaterial3D.new()
	m_wet.albedo_texture = load("res://assets/textures/pbr/dry_basalt/raw/albedo.png") as Texture2D
	m_wet.normal_enabled = true
	m_wet.normal_texture = load("res://assets/textures/pbr/dry_basalt/raw/normal_gl.png") as Texture2D
	m_wet.albedo_color = Color(0.38, 0.40, 0.42)
	m_wet.roughness = 0.15

	# 4. Mirror Chrome Reference (Sky CUBEMAP_PASS & Split-Ambient Check)
	var m_chrome := StandardMaterial3D.new()
	m_chrome.albedo_color = Color(0.95, 0.95, 0.95)
	m_chrome.metallic = 1.0
	m_chrome.roughness = 0.04

	var mats: Array[Material] = [m_grey, m_basalt, m_wet, m_chrome]
	for idx: int in range(mats.size()):
		var x_off: float = (float(idx) - 1.5) * 1.25
		var ped := MeshInstance3D.new()
		var pbox := CylinderMesh.new()
		pbox.top_radius = 0.22
		pbox.bottom_radius = 0.26
		pbox.height = 0.85
		ped.mesh = pbox
		ped.material_override = m_grey
		ped.position = Vector3(x_off, 0.42, 0.0)
		_calibration_rig.add_child(ped)

		var sph := MeshInstance3D.new()
		sph.mesh = sphere_mesh
		sph.material_override = mats[idx]
		sph.position = Vector3(x_off, 1.32, 0.0)
		_calibration_rig.add_child(sph)


# ---------------------------------------------------------------------------
# 9. Six Deterministic Look-Dev Cameras & Capture Runner
# ---------------------------------------------------------------------------

func _setup_cameras_and_shots() -> void:
	_camera = Camera3D.new()
	_camera.name = "LookDevCamera"
	_camera.fov = 56.0
	_camera.near = 0.08
	_camera.far = 260.0
	_camera.current = true
	add_child(_camera)

	var h_ridge: float = _sample_height(-9.5, 16.5)
	var h_foliage: float = _sample_height(-2.2, 6.2)
	var h_croft: float = _sample_height(-8.0, -4.0)
	var h_cal: float = _sample_height(-30.0, 26.0)
	var h_read: float = _sample_height(-5.5, 11.5)

	_shots = [
		{
			"file": "01_moor_hero_vista.png",
			"pos": Vector3(-9.5, h_ridge + 2.35, 16.5),
			"target": Vector3(2.5, 2.2, -5.0),
			"fov": 58.0,
			"show_cal": false,
		},
		{
			"file": "02_foliage_backlit_closeup.png",
			"pos": Vector3(-2.2, h_foliage + 0.92, 6.2),
			"target": Vector3(-6.2, h_foliage + 0.55, 2.2),
			"fov": 48.0,
			"show_cal": false,
		},
		{
			"file": "03_basalt_lichen_wetness.png",
			"pos": Vector3(13.8, 2.35, 3.8),
			"target": Vector3(8.2, 0.95, -0.2),
			"fov": 46.0,
			"show_cal": false,
		},
		{
			"file": "04_hearth_amber_mist.png",
			"pos": Vector3(-2.4, h_croft + 1.85, 2.8),
			"target": Vector3(-7.4, h_croft + 1.35, -3.2),
			"fov": 50.0,
			"show_cal": false,
		},
		{
			"file": "05_calibration_spheres.png",
			"pos": Vector3(-30.0, h_cal + 1.55, 30.8),
			"target": Vector3(-30.0, h_cal + 1.25, 26.0),
			"fov": 42.0,
			"show_cal": true,
		},
		{
			"file": "06_silhouette_800p_readability.png",
			"pos": Vector3(-5.5, h_read + 2.15, 11.5),
			"target": Vector3(6.8, 1.35, -0.6),
			"fov": 54.0,
			"show_cal": false,
		},
	]


func _apply_shot(idx: int) -> void:
	_active_shot_idx = clampi(idx, 0, _shots.size() - 1)
	var shot: Dictionary = _shots[_active_shot_idx]
	_calibration_rig.visible = bool(shot["show_cal"])
	_camera.fov = float(shot["fov"])
	_camera.global_position = shot["pos"] as Vector3
	_camera.look_at(shot["target"] as Vector3, Vector3.UP)


func _run_capture_sequence() -> void:
	# macOS Metal window occlusion guards (per .agents/LESSONS.md M0.4)
	OS.low_processor_usage_mode = false
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	DisplayServer.window_set_flag(DisplayServer.WINDOW_FLAG_ALWAYS_ON_TOP, true)
	Engine.max_fps = 0

	DirAccess.make_dir_recursive_absolute(_out_dir)

	# Initial warmup for Terrain3D clipmaps, volumetric fog temporal reprojection & TAA
	_apply_shot(0)
	for _w: int in range(36):
		await get_tree().process_frame

	var frame_times_ms: Array[float] = []
	var captured_files: Array[String] = []

	for idx: int in range(_shots.size()):
		_apply_shot(idx)
		# Settle 16 frames per shot (lets TAA + volumetric fog converge) while timing GPU/frame loop
		var last_usec: int = Time.get_ticks_usec()
		for f: int in range(18):
			await get_tree().process_frame
			var now_usec: int = Time.get_ticks_usec()
			if f >= 4:
				frame_times_ms.append(float(now_usec - last_usec) / 1000.0)
			last_usec = now_usec

		await RenderingServer.frame_post_draw
		var img: Image = get_viewport().get_texture().get_image()
		var fname: String = str(_shots[idx]["file"])
		var full_path: String = _out_dir.path_join(fname)
		var save_err: Error = img.save_png(full_path)
		if save_err != OK:
			push_error("LookDevGym: Failed saving %s (err=%d)" % [full_path, int(save_err)])
		else:
			captured_files.append(fname)

	frame_times_ms.sort()
	var avg_ms: float = 0.0
	for ft: float in frame_times_ms:
		avg_ms += ft
	if not frame_times_ms.is_empty():
		avg_ms /= float(frame_times_ms.size())
	var p95_idx: int = clampi(int(floor(float(frame_times_ms.size()) * 0.95)), 0, maxi(0, frame_times_ms.size() - 1))
	var p95_ms: float = frame_times_ms[p95_idx] if not frame_times_ms.is_empty() else 0.0

	var vp_size: Vector2i = get_viewport().get_visible_rect().size
	var telemetry: Dictionary = {
		"scene": "scenes/lookdev_gym/lookdev_gym.tscn",
		"resolution": "%dx%d" % [vp_size.x, vp_size.y],
		"shots_captured": captured_files,
		"samples": frame_times_ms.size(),
		"avg_frame_time_ms": snappedf(avg_ms, 0.01),
		"p95_frame_time_ms": snappedf(p95_ms, 0.01),
		"budget_ms": 16.7,
		"within_budget": p95_ms <= 16.7,
		"renderer": RenderingServer.get_current_rendering_method(),
	}

	var f_out := FileAccess.open(_out_dir.path_join("telemetry.json"), FileAccess.WRITE)
	if f_out != null:
		f_out.store_string(JSON.stringify(telemetry, "\t"))
		f_out.close()

	print("LookDevGym capture complete: avg=%.2f ms, p95=%.2f ms, shots=%d" % [avg_ms, p95_ms, captured_files.size()])
	get_tree().quit(0)
