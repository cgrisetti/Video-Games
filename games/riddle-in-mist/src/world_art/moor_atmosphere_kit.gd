class_name MoorAtmosphereKit
extends RefCounted

## Reusable Atmospheric Romantic Realism environment, lighting & PBR material kit
## extracted from the verified M2.0b Look-Dev Gym and extended for M2.2a poetic atmosphere
## (ADR-002, ADR-003, ADR-016, M2_ART_BIBLE.md §2.4).
## Configures AgX tonemapping, CUBEMAP_PASS split-ambient sky with peat-indigo shadow fill,
## half-res SSAO, FOG_MODE_DEPTH Fog Curtain, VolumetricFog + living scrolling mist FogVolumes
## (TarnMistVolume, PeatHollowMistVolume, GroveMistVolume), ~110s cloud-rift chiaroscuro,
## and shared Look-Dev shader materials.

const SKY_SHADER_PATH: String = "res://src/shaders/sky_romantic_overcast.gdshader"
const CLOUD_NOISE_PATH: String = "res://assets/textures/sky/atlantic_clouds_noise.png"
const BASALT_SHADER_PATH: String = "res://src/shaders/triplanar_basalt_moss_wet.gdshader"
const FOLIAGE_SHADER_PATH: String = "res://src/shaders/foliage_romantic.gdshader"
const TARN_WATER_SHADER_PATH: String = "res://src/shaders/fresnel_star_tarn.gdshader"
const LIVING_MIST_SHADER_PATH: String = "res://src/shaders/living_threshold_mist.gdshader"
const RIPPLE_NORMAL_PATH: String = "res://assets/textures/water/ripple_normal.png"

const DEFAULT_FOG_BEGIN_M: float = 28.0
const DEFAULT_FOG_END_M: float = 228.0

const CLOUD_RIFT_CYCLE_SEC: float = 110.0
const CLOUD_DRIFT_SPEED_MPS: float = 1.8
const SUN_ENERGY_MIN: float = 1.22
const SUN_ENERGY_MAX: float = 1.62
const ATLANTIC_SILVER_COLOR: Color = Color(0.8549, 0.9020, 0.9490) # #DAE6F2
const SILVER_OCHRE_COLOR: Color = Color(0.9294, 0.8980, 0.8235)    # #EDE5D2
const GROVE_MIST_CENTER_POS: Vector3 = Vector3(-46.0, 7.6, 36.0)
const GROVE_MIST_SIZE: Vector3 = Vector3(56.0, 4.4, 52.0)


static func apply_to_domain(
	root_node: Node3D,
	world_env: WorldEnvironment,
	sun_light: DirectionalLight3D,
	tarn_center_pos: Vector3 = Vector3(138.0, 0.0, 10.0),
	fog_depth_begin_m: float = DEFAULT_FOG_BEGIN_M,
	fog_depth_end_m: float = DEFAULT_FOG_END_M
) -> Dictionary:
	if root_node != null and root_node.get_viewport() != null:
		var vp: Viewport = root_node.get_viewport()
		vp.use_taa = true
		vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_BILINEAR

	var sky_mat: ShaderMaterial = ShaderMaterial.new()
	var sky_shader: Shader = load(SKY_SHADER_PATH) as Shader
	if sky_shader != null:
		sky_mat.shader = sky_shader
	var cloud_tex: Texture2D = load(CLOUD_NOISE_PATH) as Texture2D
	if cloud_tex != null:
		sky_mat.set_shader_parameter(&"cloud_noise", cloud_tex)
	sky_mat.set_shader_parameter(&"zenith_color", Color(0.28, 0.36, 0.43))
	sky_mat.set_shader_parameter(&"horizon_color", Color(0.58, 0.65, 0.70))
	sky_mat.set_shader_parameter(&"ground_bounce_color", Color(0.11, 0.13, 0.17))
	sky_mat.set_shader_parameter(&"peat_indigo_fill", Color(0.08, 0.10, 0.17))
	sky_mat.set_shader_parameter(&"peat_indigo_strength", 0.42)
	sky_mat.set_shader_parameter(&"cloud_highlight", Color(0.82, 0.86, 0.89))
	sky_mat.set_shader_parameter(&"cloud_shadow", Color(0.26, 0.33, 0.39))
	sky_mat.set_shader_parameter(&"cloud_coverage", 0.74)
	sky_mat.set_shader_parameter(&"ambient_boost", 1.15)

	var sky: Sky = Sky.new()
	sky.sky_material = sky_mat
	sky.radiance_size = Sky.RADIANCE_SIZE_256

	var env: Environment = Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_sky_contribution = 1.0
	env.ambient_light_energy = 1.12
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY

	# Film-grade AgX tonemapping (ADR-002)
	env.tonemap_mode = Environment.TONE_MAPPER_AGX
	env.tonemap_exposure = 1.12

	# Grounded SSAO contact (SDFGI, VoxelGI, SSIL strictly OFF per ADR-003 budget)
	env.sdfgi_enabled = false
	env.ssao_enabled = true
	env.ssao_radius = 1.05
	env.ssao_intensity = 1.55
	env.ssao_power = 1.40
	env.ssao_detail = 0.55
	env.ssil_enabled = false

	# Soft HDR firelight bloom only above 1.15 HDR (never clips overcast sky)
	env.glow_enabled = true
	env.glow_normalized = true
	env.glow_intensity = 0.54
	env.glow_bloom = 0.08
	env.glow_hdr_threshold = 1.15

	# Deterministic FOG_MODE_DEPTH Fog Curtain (28..228m keeps 145m Arrival Ridge -> Croft beacon crisp while swallowing far crags)
	env.fog_enabled = true
	env.fog_mode = Environment.FOG_MODE_DEPTH
	env.fog_light_color = Color(0.50, 0.58, 0.63)
	env.fog_light_energy = 1.02
	env.fog_depth_begin = fog_depth_begin_m
	env.fog_depth_end = fog_depth_end_m
	env.fog_depth_curve = 1.65
	env.fog_aerial_perspective = 0.42
	env.fog_sky_affect = 0.36

	# Layered VolumetricFog for Croft AreaLight3D mist-slicing (gentle density preserves 145m ridge -> croft beacon!)
	env.volumetric_fog_enabled = true
	env.volumetric_fog_density = 0.0042
	env.volumetric_fog_albedo = Color(0.58, 0.65, 0.70)
	env.volumetric_fog_anisotropy = 0.44
	env.volumetric_fog_length = 105.0
	env.volumetric_fog_temporal_reprojection_enabled = true

	env.adjustment_enabled = true
	env.adjustment_contrast = 1.05
	env.adjustment_saturation = 0.96

	if world_env != null:
		world_env.environment = env

	# Soft WNW North Atlantic OvercastKeyLight (2 shadow cascades)
	if sun_light != null:
		sun_light.name = "OvercastKeyLight"
		sun_light.rotation_degrees = Vector3(-30.0, -40.0, 0.0)
		sun_light.light_color = ATLANTIC_SILVER_COLOR
		sun_light.light_energy = 1.38
		sun_light.light_volumetric_fog_energy = 0.52
		sun_light.shadow_enabled = true
		sun_light.shadow_opacity = 0.72
		sun_light.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
		sun_light.directional_shadow_max_distance = 110.0
		sun_light.directional_shadow_fade_start = 0.78
		sun_light.shadow_blur = 2.8
		sun_light.shadow_bias = 0.05

	RenderingServer.global_shader_parameter_set(&"cloud_drift_offset", Vector2.ZERO)
	RenderingServer.global_shader_parameter_set(&"mist_calm_factor", 0.0)

	var tarn_fog: FogVolume = null
	var grove_fog: FogVolume = null
	if root_node != null:
		tarn_fog = _ensure_fog_volume(root_node, "TarnMistVolume")
		tarn_fog.position = Vector3(tarn_center_pos.x, tarn_center_pos.y + 1.45, tarn_center_pos.z)
		tarn_fog.size = Vector3(84.0, 3.2, 68.0)
		tarn_fog.material = create_living_mist_material(0.038, Color(0.60, 0.68, 0.73), 0.45, 0.14)

		# Subtle low-lying peat hollow mist ribbon between White Stones and Tarn shoreline
		var hollow_fog: FogVolume = _ensure_fog_volume(root_node, "PeatHollowMistVolume")
		hollow_fog.position = Vector3(76.0, 1.8, 12.0)
		hollow_fog.size = Vector3(44.0, 2.8, 72.0)
		hollow_fog.material = create_living_mist_material(0.022, Color(0.58, 0.66, 0.71), 0.55, 0.13)

		# Sheltered low-curling mist veil drifting through the SW Caledonian Pine Grove
		grove_fog = _ensure_fog_volume(root_node, "GroveMistVolume")
		grove_fog.position = GROVE_MIST_CENTER_POS
		grove_fog.size = GROVE_MIST_SIZE
		grove_fog.material = create_living_mist_material(0.028, Color(0.54, 0.63, 0.68), 0.52, 0.11)

	return {
		"environment": env,
		"sky_material": sky_mat,
		"tarn_fog_volume": tarn_fog,
		"grove_fog_volume": grove_fog,
	}


static func step_poetic_atmosphere(
	sun_light: DirectionalLight3D,
	elapsed_sec: float,
	calm_factor: float
) -> void:
	## Drives the ~110 s drifting cloud-rift chiaroscuro (M2_ART_BIBLE §2.4):
	## smoothly modulates OvercastKeyLight energy (1.22 <-> 1.62) and tint (#DAE6F2 <-> #EDE5D2),
	## while advancing world-space cloud_drift_offset and syncing mist_calm_factor for FogVolumes.
	var phase: float = (elapsed_sec / CLOUD_RIFT_CYCLE_SEC) * TAU
	var rift_t: float = clampf(0.5 + 0.42 * sin(phase) + 0.10 * sin(phase * 2.0 + 0.7), 0.0, 1.0)
	if sun_light != null:
		sun_light.light_energy = lerpf(SUN_ENERGY_MIN, SUN_ENERGY_MAX, rift_t)
		sun_light.light_color = ATLANTIC_SILVER_COLOR.lerp(SILVER_OCHRE_COLOR, rift_t)

	var wind_dir: Vector2 = Vector2(0.85, 0.52).normalized()
	var drift_offset: Vector2 = -wind_dir * (elapsed_sec * CLOUD_DRIFT_SPEED_MPS)
	RenderingServer.global_shader_parameter_set(&"cloud_drift_offset", drift_offset)
	RenderingServer.global_shader_parameter_set(&"mist_calm_factor", clampf(calm_factor, 0.0, 1.0))


static func create_living_mist_material(
	base_density: float = 0.036,
	mist_albedo: Color = Color(0.58, 0.66, 0.72),
	edge_fade: float = 0.45,
	scroll_speed: float = 0.14
) -> ShaderMaterial:
	var mat: ShaderMaterial = ShaderMaterial.new()
	var mist_shader: Shader = load(LIVING_MIST_SHADER_PATH) as Shader
	if mist_shader != null:
		mat.shader = mist_shader
	mat.set_shader_parameter(&"base_density", base_density)
	mat.set_shader_parameter(&"mist_albedo", mist_albedo)
	mat.set_shader_parameter(&"mist_shadow_tint", Color(mist_albedo.r * 0.62, mist_albedo.g * 0.66, mist_albedo.b * 0.74))
	mat.set_shader_parameter(&"edge_fade", edge_fade)
	mat.set_shader_parameter(&"scroll_speed", scroll_speed)
	mat.set_shader_parameter(&"calm_thin_amount", 0.18)
	mat.set_shader_parameter(&"calm_lift_amount", 0.14)
	return mat


static func _ensure_fog_volume(root_node: Node3D, volume_name: String) -> FogVolume:
	var existing: Node = root_node.get_node_or_null(volume_name)
	if existing is FogVolume:
		return existing as FogVolume
	var vol: FogVolume = FogVolume.new()
	vol.name = volume_name
	root_node.add_child(vol)
	return vol


static func create_basalt_material(
	lichen_strength: float = 0.34,
	rock_brightness: float = 0.58,
	local_water_override: float = -999.0,
	uv_scale: float = 0.42
) -> ShaderMaterial:
	var mat: ShaderMaterial = ShaderMaterial.new()
	mat.shader = load(BASALT_SHADER_PATH) as Shader
	mat.set_shader_parameter(&"rock_albedo_height", load("res://assets/textures/pbr/dry_basalt/albedo_height.png") as Texture2D)
	mat.set_shader_parameter(&"rock_normal_rough", load("res://assets/textures/pbr/dry_basalt/normal_roughness.png") as Texture2D)
	mat.set_shader_parameter(&"moss_albedo_height", load("res://assets/textures/pbr/heather_moss/albedo_height.png") as Texture2D)
	mat.set_shader_parameter(&"moss_normal_rough", load("res://assets/textures/pbr/heather_moss/normal_roughness.png") as Texture2D)
	mat.set_shader_parameter(&"uv_scale", uv_scale)
	mat.set_shader_parameter(&"rock_brightness", rock_brightness)
	mat.set_shader_parameter(&"rock_tint", Color(0.72, 0.78, 0.84))
	mat.set_shader_parameter(&"moss_threshold", 0.64)
	mat.set_shader_parameter(&"moss_strength", 0.56)
	mat.set_shader_parameter(&"lichen_threshold", 0.76)
	mat.set_shader_parameter(&"lichen_strength", lichen_strength)
	mat.set_shader_parameter(&"lichen_color", Color(0.60, 0.65, 0.56))
	mat.set_shader_parameter(&"wet_band_height", 0.42)
	mat.set_shader_parameter(&"local_water_override", local_water_override)
	mat.set_shader_parameter(&"wet_sheen_color", Color(0.18, 0.24, 0.36))
	mat.set_shader_parameter(&"wet_sheen_strength", 0.26)
	mat.set_shader_parameter(&"cloud_dapple_strength", 0.12)
	return mat


static func create_weathered_stone_material(
	rock_brightness: float = 0.64,
	uv_scale: float = 0.50,
	moss_strength: float = 0.55,
	lichen_strength: float = 0.18,
	rock_tint: Color = Color(0.84, 0.80, 0.74)
) -> ShaderMaterial:
	var mat: ShaderMaterial = ShaderMaterial.new()
	mat.shader = load(BASALT_SHADER_PATH) as Shader
	mat.set_shader_parameter(&"rock_albedo_height", load("res://assets/textures/pbr/weathered_stone/albedo_height.png") as Texture2D)
	mat.set_shader_parameter(&"rock_normal_rough", load("res://assets/textures/pbr/weathered_stone/normal_roughness.png") as Texture2D)
	mat.set_shader_parameter(&"moss_albedo_height", load("res://assets/textures/pbr/heather_moss/albedo_height.png") as Texture2D)
	mat.set_shader_parameter(&"moss_normal_rough", load("res://assets/textures/pbr/heather_moss/normal_roughness.png") as Texture2D)
	mat.set_shader_parameter(&"uv_scale", uv_scale)
	mat.set_shader_parameter(&"rock_brightness", rock_brightness)
	mat.set_shader_parameter(&"rock_tint", rock_tint)
	mat.set_shader_parameter(&"moss_threshold", 0.60)
	mat.set_shader_parameter(&"moss_strength", moss_strength)
	mat.set_shader_parameter(&"lichen_strength", lichen_strength)
	mat.set_shader_parameter(&"local_water_override", -100.0)
	mat.set_shader_parameter(&"wet_sheen_strength", 0.0)
	mat.set_shader_parameter(&"cloud_dapple_strength", 0.10)
	return mat


static func create_foliage_material(
	albedo_path: String,
	normal_path: String,
	tint_base: Color,
	tint_tip: Color,
	wind_strength: float = 0.14,
	fade_start_dist: float = 140.0,
	fade_end_dist: float = 190.0,
	fade_sink_min: float = 0.85
) -> ShaderMaterial:
	var mat: ShaderMaterial = ShaderMaterial.new()
	mat.shader = load(FOLIAGE_SHADER_PATH) as Shader
	mat.set_shader_parameter(&"albedo_tex", load(albedo_path) as Texture2D)
	mat.set_shader_parameter(&"normal_tex", load(normal_path) as Texture2D)
	mat.set_shader_parameter(&"tint_base", tint_base)
	mat.set_shader_parameter(&"tint_tip", tint_tip)
	mat.set_shader_parameter(&"normal_up_blend", 0.76)
	mat.set_shader_parameter(&"root_ao_strength", 0.34)
	mat.set_shader_parameter(&"backlight_strength", 0.58)
	mat.set_shader_parameter(&"sky_bounce_lift", 0.045)
	mat.set_shader_parameter(&"roughness_val", 0.86)
	mat.set_shader_parameter(&"wind_strength", wind_strength)
	mat.set_shader_parameter(&"fade_start_dist", fade_start_dist)
	mat.set_shader_parameter(&"fade_end_dist", fade_end_dist)
	mat.set_shader_parameter(&"fade_sink_min", fade_sink_min)
	mat.set_shader_parameter(&"cloud_dapple_strength", 0.14)
	return mat


static func create_star_tarn_material(glamour_intensity: float = 1.0) -> ShaderMaterial:
	var mat: ShaderMaterial = ShaderMaterial.new()
	mat.shader = load(TARN_WATER_SHADER_PATH) as Shader
	mat.set_shader_parameter(&"ripple_normal", load(RIPPLE_NORMAL_PATH) as Texture2D)
	mat.set_shader_parameter(&"peat_water_color", Color(0.004, 0.008, 0.016))
	mat.set_shader_parameter(&"overcast_reflect_color", Color(0.36, 0.45, 0.51))
	mat.set_shader_parameter(&"overcast_deep_color", Color(0.16, 0.22, 0.27))
	mat.set_shader_parameter(&"glamour_intensity", glamour_intensity)
	mat.set_shader_parameter(&"star_hdr_boost", 4.9)
	mat.set_shader_parameter(&"star_density_scale", 62.0)
	mat.set_shader_parameter(&"ripple_scale", 0.14)
	mat.set_shader_parameter(&"ripple_speed", 0.020)
	mat.set_shader_parameter(&"ripple_strength", 0.042)
	mat.set_shader_parameter(&"resolve_ripple_radius", -1.0)
	mat.set_shader_parameter(&"resolve_origin_xz", Vector2(97.2, 10.0))
	return mat
