class_name LookDevGym
extends Node3D

## M2.0b Look-Dev Gym Proof — Pass 2 Refined (Atmospheric Romantic Realism — Amended ADR-002).
## 96x96m North Atlantic calibration diorama: Terrain3D v1.1 height-blended CC0 PBR strata,
## lush bent-normal MultiMesh heather/sedge/bog reeds, organic dappled-lichen volcanic basalt
## promontory + dark rippling peat tarn, grounded weathered dry-stone croft hearth with 2500K
## AreaLight3D slicing VolumetricFog, AgX + split-ambient sky, SSAO, and 6-shot capture rig.

const WATER_LEVEL: float = 0.36
const TERRAIN_ORIGIN_XZ: Vector2 = Vector2(-64.0, -64.0)
const TERRAIN_SPACING: float = 0.5
const TERRAIN_GRID: int = 256


class TexSpec extends RefCounted:
	var name: String
	var dir: String
	var color: Color
	var uv_scale: float
	var normal_depth: float
	var roughness: float

	func _init(p_name: String, p_dir: String, p_color: Color, p_uv: float, p_nd: float, p_r: float) -> void:
		name = p_name
		dir = p_dir
		color = p_color
		uv_scale = p_uv
		normal_depth = p_nd
		roughness = p_r


class BoulderSpec extends RefCounted:
	var pos: Vector2
	var ext: Vector3
	var rot: float
	var seed_val: int

	func _init(p_pos: Vector2, p_ext: Vector3, p_rot: float, p_seed: int) -> void:
		pos = p_pos
		ext = p_ext
		rot = p_rot
		seed_val = p_seed


class WallPart extends RefCounted:
	var name: String
	var size: Vector3
	var pos: Vector3

	func _init(p_name: String, p_size: Vector3, p_pos: Vector3) -> void:
		name = p_name
		size = p_size
		pos = p_pos


class PineSpec extends RefCounted:
	var pos: Vector2
	var height: float
	var lean: float
	var seed_val: int

	func _init(p_pos: Vector2, p_h: float, p_lean: float, p_seed: int) -> void:
		pos = p_pos
		height = p_h
		lean = p_lean
		seed_val = p_seed


class ShotSpec extends RefCounted:
	var file: String
	var pos: Vector3
	var target: Vector3
	var fov: float
	var show_cal: bool

	func _init(p_file: String, p_pos: Vector3, p_target: Vector3, p_fov: float, p_cal: bool) -> void:
		file = p_file
		pos = p_pos
		target = p_target
		fov = p_fov
		show_cal = p_cal


var _terrain: Terrain3D = null
var _world_env: WorldEnvironment = null
var _sun_light: DirectionalLight3D = null
var _tarn_water_mat: ShaderMaterial = null
var _tarn_water_mesh: MeshInstance3D = null
var _camera: Camera3D = null
var _calibration_rig: Node3D = null
var _shots: Array[ShotSpec] = []
var _active_shot_idx: int = 0
var _capture_mode: bool = false
var _out_dir: String = "/tmp/lookdev_sheet"
var _hearth_preset_active: bool = false
var _glamour_enabled: bool = true
var _surge_high_active: bool = false


func _ready() -> void:
	_parse_cli_args()

	get_viewport().use_taa = true
	get_viewport().scaling_3d_mode = Viewport.SCALING_3D_MODE_BILINEAR

	RenderingServer.global_shader_parameter_set(&"surge_water_height", WATER_LEVEL)
	RenderingServer.global_shader_parameter_set(&"player_world_pos", Vector3(0.0, -100.0, 0.0))

	_build_environment_and_lights()
	_build_terrain3d()
	_build_peat_tarn_water()
	_build_basalt_promontory_and_rocks()
	_build_croft_hearth_corner()
	_build_ecological_foliage_and_pines()
	_build_m22b_hero_showcase()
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
			var idx: int = int(key_ev.keycode) - int(KEY_1)
			if idx >= 0 and idx < _shots.size():
				_apply_shot(idx)
			elif key_ev.keycode == KEY_H:
				_toggle_hearth_preset()
			elif key_ev.keycode == KEY_G:
				_toggle_star_glamour()
			elif key_ev.keycode == KEY_T:
				_toggle_surge_water()
			elif key_ev.keycode == KEY_ESCAPE:
				get_tree().quit()


func _toggle_hearth_preset() -> void:
	_hearth_preset_active = not _hearth_preset_active
	if _world_env == null or _world_env.environment == null or _sun_light == null:
		return
	var env: Environment = _world_env.environment
	if _hearth_preset_active:
		env.ambient_light_energy = 0.48
		env.fog_light_color = Color(0.28, 0.34, 0.40)
		env.volumetric_fog_density = 0.022
		env.tonemap_exposure = 1.08
		_sun_light.light_energy = 0.48
		_sun_light.light_color = Color(0.68, 0.78, 0.90)
	else:
		env.ambient_light_energy = 1.15
		env.fog_light_color = Color(0.54, 0.62, 0.67)
		env.volumetric_fog_density = 0.015
		env.tonemap_exposure = 1.12
		_sun_light.light_energy = 1.38
		_sun_light.light_color = Color(0.86, 0.91, 0.96)


func _toggle_star_glamour() -> void:
	_glamour_enabled = not _glamour_enabled
	if _tarn_water_mat != null:
		_tarn_water_mat.set_shader_parameter(&"glamour_intensity", 1.0 if _glamour_enabled else 0.0)


func _toggle_surge_water() -> void:
	_surge_high_active = not _surge_high_active
	var target_y: float = 0.96 if _surge_high_active else WATER_LEVEL
	RenderingServer.global_shader_parameter_set(&"surge_water_height", target_y)
	if _tarn_water_mesh != null:
		_tarn_water_mesh.position.y = target_y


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
# 1. Analytical Height & Ecology Field (Enclosed Glacial Cirque — Zero Flat Edge)
# ---------------------------------------------------------------------------

func _sample_height(x: float, z: float) -> float:
	# Dramatic encircling Highland cirque ridges so every horizon recedes into misty crags
	var ridge_sw: float = clampf((-x * 0.11 + z * 0.09 - 0.5), 0.0, 11.0) * 0.58
	var crag_nw: float = 12.8 * exp(-((x + 26.0) * (x + 26.0) / 360.0 + (z + 24.0) * (z + 24.0) / 280.0))
	var far_hill_n: float = 11.5 * exp(-((x - 4.0) * (x - 4.0) / 560.0 + (z + 39.0) * (z + 39.0) / 250.0))
	var far_crag_ne: float = 13.5 * exp(-((x - 36.0) * (x - 36.0) / 420.0 + (z + 32.0) * (z + 32.0) / 300.0))
	var far_headland_e: float = 10.5 * exp(-((x - 48.0) * (x - 48.0) / 320.0 + (z - 4.0) * (z - 4.0) / 520.0))

	var undul: float = (
		sin(x * 0.09 + 0.4) * cos(z * 0.085 - 0.2) * 0.72
		+ sin(x * 0.21 - z * 0.17) * 0.24
		+ cos(x * 0.43 + z * 0.37) * 0.08
	)

	var h: float = 1.42 + ridge_sw + crag_nw + far_hill_n + far_crag_ne + far_headland_e + undul

	# Carve glacial peat tarn basin cleanly below WATER_LEVEL (0.36) on the East (+X)
	var tarn_dist: float = Vector2((x - 19.5) / 12.5, (z + 2.0) / 11.5).length()
	var tarn_carve: float = 1.0 - smoothstep_f(0.55, 1.32, tarn_dist)
	h = lerpf(h, -1.15, tarn_carve)

	# Sheltered croft shelf at (-8.0, -4.0)
	var croft_d: float = Vector2(x + 8.0, z + 4.0).length()
	var croft_blend: float = 1.0 - smoothstep_f(3.8, 8.8, croft_d)
	h = lerpf(h, 2.05, croft_blend)

	# Neutral calibration alcove at (-30.0, +26.0)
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
# 2. WorldEnvironment (AgX, Split-Ambient Sky, SSAO, VolumetricFog)
# ---------------------------------------------------------------------------

func _build_environment_and_lights() -> void:
	var sky_mat := ShaderMaterial.new()
	sky_mat.shader = load("res://src/shaders/sky_romantic_overcast.gdshader") as Shader
	var cloud_tex: Texture2D = load("res://assets/textures/sky/atlantic_clouds_noise.png") as Texture2D
	sky_mat.set_shader_parameter(&"cloud_noise", cloud_tex)
	sky_mat.set_shader_parameter(&"zenith_color", Color(0.29, 0.37, 0.44))
	sky_mat.set_shader_parameter(&"horizon_color", Color(0.60, 0.67, 0.72))
	sky_mat.set_shader_parameter(&"ground_bounce_color", Color(0.14, 0.17, 0.14))
	sky_mat.set_shader_parameter(&"cloud_highlight", Color(0.82, 0.86, 0.89))
	sky_mat.set_shader_parameter(&"cloud_shadow", Color(0.26, 0.33, 0.39))
	sky_mat.set_shader_parameter(&"cloud_coverage", 0.74)
	sky_mat.set_shader_parameter(&"ambient_boost", 1.16)

	var sky := Sky.new()
	sky.sky_material = sky_mat
	sky.radiance_size = Sky.RADIANCE_SIZE_256

	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_sky_contribution = 1.0
	env.ambient_light_energy = 1.12
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY

	# Film-grade AgX calibrated to 18% grey sphere (rich Romantic highlights + open shadow detail)
	env.tonemap_mode = Environment.TONE_MAPPER_AGX
	env.tonemap_exposure = 1.12

	# Grounded SSAO contact (SDFGI & VoxelGI OFF; SSIL off to keep 1080p firmly <= 16.7ms)
	env.sdfgi_enabled = false
	env.ssao_enabled = true
	env.ssao_radius = 1.05
	env.ssao_intensity = 1.55
	env.ssao_power = 1.40
	env.ssao_detail = 0.55
	env.ssil_enabled = false

	# Soft HDR firelight bloom only above 1.15 HDR
	env.glow_enabled = true
	env.glow_normalized = true
	env.glow_intensity = 0.52
	env.glow_bloom = 0.08
	env.glow_hdr_threshold = 1.15

	# 3-Band Depth Fog Curtain (ADR-002 + LESSONS.md: explicit FOG_MODE_DEPTH)
	env.fog_enabled = true
	env.fog_mode = Environment.FOG_MODE_DEPTH
	env.fog_light_color = Color(0.50, 0.58, 0.63)
	env.fog_light_energy = 1.05
	env.fog_depth_begin = 14.0
	env.fog_depth_end = 92.0
	env.fog_depth_curve = 1.12
	env.fog_aerial_perspective = 0.48
	env.fog_sky_affect = 0.42

	# Volumetric Fog for Hearth AreaLight3D mist-slicing
	env.volumetric_fog_enabled = true
	env.volumetric_fog_density = 0.014
	env.volumetric_fog_albedo = Color(0.58, 0.65, 0.70)
	env.volumetric_fog_anisotropy = 0.38
	env.volumetric_fog_length = 85.0
	env.volumetric_fog_temporal_reprojection_enabled = true

	env.adjustment_enabled = true
	env.adjustment_contrast = 1.05
	env.adjustment_saturation = 0.96

	_world_env = WorldEnvironment.new()
	_world_env.name = "WorldEnvironment"
	_world_env.environment = env
	add_child(_world_env)

	# Diffused North Atlantic overcast key light (WNW azimuth, soft blurred shadows)
	_sun_light = DirectionalLight3D.new()
	_sun_light.name = "OvercastKeyLight"
	_sun_light.rotation_degrees = Vector3(-30.0, -40.0, 0.0)
	_sun_light.light_color = Color(0.86, 0.91, 0.96)
	_sun_light.light_energy = 1.38
	_sun_light.light_volumetric_fog_energy = 0.58
	_sun_light.shadow_enabled = true
	_sun_light.shadow_opacity = 0.72
	_sun_light.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
	_sun_light.directional_shadow_max_distance = 80.0
	_sun_light.directional_shadow_fade_start = 0.76
	_sun_light.shadow_blur = 2.8
	_sun_light.shadow_bias = 0.05
	add_child(_sun_light)

	# Low-lying sea-haar mist FogVolume hovering over the peat tarn
	var bog_fog := FogVolume.new()
	bog_fog.name = "TarnMistVolume"
	bog_fog.position = Vector3(19.0, 1.35, -3.0)
	bog_fog.size = Vector3(36.0, 3.0, 34.0)
	var fog_mat := FogMaterial.new()
	fog_mat.density = 0.052
	fog_mat.albedo = Color(0.60, 0.68, 0.73)
	fog_mat.edge_fade = 0.45
	bog_fog.material = fog_mat
	add_child(bog_fog)


# ---------------------------------------------------------------------------
# 3. Terrain3D v1.1 Height-Blended CC0 PBR Terrain
# ---------------------------------------------------------------------------

func _build_terrain3d() -> void:
	_terrain = Terrain3D.new()
	_terrain.name = "Terrain3D"
	_terrain.free_editor_textures = false
	_terrain.region_size = Terrain3D.SIZE_256
	_terrain.vertex_spacing = TERRAIN_SPACING
	_terrain.mesh_lods = 5
	_terrain.mesh_size = 48
	_terrain.collision_mode = Terrain3DCollision.DISABLED

	var assets := Terrain3DAssets.new()
	var tex_specs: Array[TexSpec] = [
		TexSpec.new("HeatherMoss", "res://assets/textures/pbr/heather_moss", Color(0.56, 0.64, 0.52), 0.24, 1.05, 0.12),
		TexSpec.new("DryBasalt", "res://assets/textures/pbr/dry_basalt", Color(0.48, 0.53, 0.58), 0.18, 1.25, 0.02),
		TexSpec.new("WetPeat", "res://assets/textures/pbr/wet_peat", Color(0.36, 0.34, 0.31), 0.28, 1.05, -0.40),
		TexSpec.new("WeatheredTrail", "res://assets/textures/pbr/weathered_stone", Color(0.76, 0.74, 0.68), 0.38, 0.90, 0.08),
	]
	for idx: int in range(tex_specs.size()):
		var spec: TexSpec = tex_specs[idx]
		var ta := Terrain3DTextureAsset.new()
		ta.name = spec.name
		ta.albedo_color = spec.color
		ta.albedo_texture = load(spec.dir + "/albedo_height.png") as Texture2D
		ta.normal_texture = load(spec.dir + "/normal_roughness.png") as Texture2D
		ta.uv_scale = spec.uv_scale
		ta.normal_depth = spec.normal_depth
		ta.ao_strength = 0.78
		ta.roughness = spec.roughness
		ta.detiling_rotation = 0.32
		ta.detiling_shift = 0.42
		assets.set_texture_asset(idx, ta)
	_terrain.assets = assets

	add_child(_terrain)

	var mat: Terrain3DMaterial = _terrain.material
	mat.world_background = Terrain3DMaterial.NONE
	mat.auto_shader_enabled = true
	mat.dual_scaling_enabled = true
	mat.macro_variation_enabled = true
	mat.projection_enabled = true
	mat.set_shader_param(&"auto_slope", 1.15)
	mat.set_shader_param(&"auto_height_reduction", 0.05)
	mat.set_shader_param(&"macro_variation1", Color(0.74, 0.80, 0.75))
	mat.set_shader_param(&"macro_variation2", Color(0.84, 0.82, 0.74))
	mat.set_shader_param(&"blend_sharpness", 0.85)

	var height_img: Image = Image.create_empty(TERRAIN_GRID, TERRAIN_GRID, false, Image.FORMAT_RF)
	var control_img: Image = Image.create_empty(TERRAIN_GRID, TERRAIN_GRID, false, Image.FORMAT_RF)
	var color_img: Image = Image.create_empty(TERRAIN_GRID, TERRAIN_GRID, false, Image.FORMAT_RGBA8)

	for iz: int in range(TERRAIN_GRID):
		var wz: float = TERRAIN_ORIGIN_XZ.y + float(iz) * TERRAIN_SPACING
		for ix: int in range(TERRAIN_GRID):
			var wx: float = TERRAIN_ORIGIN_XZ.x + float(ix) * TERRAIN_SPACING
			var h: float = _sample_height(wx, wz)
			var n: Vector3 = _sample_normal(wx, wz)
			var slope_deg: float = rad_to_deg(acos(clampf(n.y, -1.0, 1.0)))
			var trail_d: float = _sheep_trail_distance(wx, wz)
			# Subtle organic edge jitter so the sheep trail doesn't look like a ruler-straight road
			var trail_jitter: float = sin(wx * 0.65 + wz * 0.45) * 0.35 + cos(wx * 1.2 - wz * 0.9) * 0.18
			var eff_trail_d: float = maxf(0.0, trail_d + trail_jitter)

			height_img.set_pixel(ix, iz, Color(h, 0.0, 0.0, 1.0))

			var ctrl_bits: int = 0
			if slope_deg > 24.0:
				var b_val: int = int(clampf((34.0 - slope_deg) / 14.0, 0.0, 0.5) * 255.0)
				ctrl_bits = Terrain3DUtil.enc_base(1) | Terrain3DUtil.enc_overlay(0) | Terrain3DUtil.enc_blend(b_val)
			elif h < WATER_LEVEL + 0.78:
				var b_val: int = int(smoothstep_f(WATER_LEVEL + 0.10, WATER_LEVEL + 0.78, h) * 255.0)
				ctrl_bits = Terrain3DUtil.enc_base(2) | Terrain3DUtil.enc_overlay(0) | Terrain3DUtil.enc_blend(b_val)
			elif eff_trail_d < 1.85:
				var b_val: int = int((1.0 - smoothstep_f(0.55, 1.85, eff_trail_d)) * 215.0)
				ctrl_bits = Terrain3DUtil.enc_base(0) | Terrain3DUtil.enc_overlay(3) | Terrain3DUtil.enc_blend(b_val)
			else:
				ctrl_bits = Terrain3DUtil.enc_auto(true)
			control_img.set_pixel(ix, iz, Color(Terrain3DUtil.as_float(ctrl_bits), 0.0, 0.0, 1.0))

			var trail_w: float = 1.0 - smoothstep_f(0.65, 1.85, eff_trail_d)
			var wet_w: float = 1.0 - smoothstep_f(WATER_LEVEL - 0.1, WATER_LEVEL + 0.90, h)
			var heather_patch: float = 0.5 + 0.5 * sin(wx * 0.14 + cos(wz * 0.12))
			var base_c := Color(0.84, 0.89, 0.82, 0.58).lerp(Color(0.76, 0.70, 0.74, 0.62), heather_patch * 0.35)
			base_c = base_c.lerp(Color(0.48, 0.46, 0.45, 0.22), wet_w)
			base_c = base_c.lerp(Color(0.98, 0.96, 0.90, 0.68), trail_w * (1.0 - wet_w) * 0.75)
			color_img.set_pixel(ix, iz, base_c)

	var imported: Array[Image] = []
	imported.resize(Terrain3DRegion.TYPE_MAX)
	imported[Terrain3DRegion.TYPE_HEIGHT] = height_img
	imported[Terrain3DRegion.TYPE_CONTROL] = control_img
	imported[Terrain3DRegion.TYPE_COLOR] = color_img

	var data: Terrain3DData = _terrain.data
	data.import_images(imported, Vector3(TERRAIN_ORIGIN_XZ.x, 0.0, TERRAIN_ORIGIN_XZ.y), 0.0, 1.0)
	data.update_maps(Terrain3DRegion.TYPE_MAX, true, false)


# ---------------------------------------------------------------------------
# 4. Dark Peat Tarn Pool Water
# ---------------------------------------------------------------------------

func _build_peat_tarn_water() -> void:
	var ripple_tex: Texture2D = load("res://assets/textures/water/ripple_normal.png") as Texture2D
	var tarn_shader: Shader = load("res://src/shaders/fresnel_star_tarn.gdshader") as Shader

	var plane := PlaneMesh.new()
	plane.size = Vector2(44.0, 42.0)
	plane.subdivide_width = 16
	plane.subdivide_depth = 16

	_tarn_water_mat = ShaderMaterial.new()
	_tarn_water_mat.shader = tarn_shader
	_tarn_water_mat.set_shader_parameter(&"ripple_normal", ripple_tex)
	_tarn_water_mat.set_shader_parameter(&"peat_water_color", Color(0.008, 0.014, 0.024))
	_tarn_water_mat.set_shader_parameter(&"overcast_reflect_color", Color(0.54, 0.62, 0.68))
	_tarn_water_mat.set_shader_parameter(&"glamour_intensity", 1.0)
	_tarn_water_mat.set_shader_parameter(&"star_hdr_boost", 3.9)
	_tarn_water_mat.set_shader_parameter(&"star_density_scale", 50.0)
	_tarn_water_mat.set_shader_parameter(&"ripple_strength", 0.04)

	_tarn_water_mesh = MeshInstance3D.new()
	_tarn_water_mesh.name = "StarSwallowedTarnWater"
	_tarn_water_mesh.mesh = plane
	_tarn_water_mesh.material_override = _tarn_water_mat
	_tarn_water_mesh.position = Vector3(18.5, WATER_LEVEL, -2.5)
	_tarn_water_mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(_tarn_water_mesh)

	# Side-by-side Unbound Reference Tide-Pool (glamour_intensity = 0.0) enclosed in a continuous sculpted basalt ring
	# so Shot 03 proves impossible winter stars (1.0) vs honest overcast mist reflection (0.0) with zero rectangular seams.
	var pool_center := Vector3(21.6, WATER_LEVEL + 0.025, 3.8)
	var unbound_disc := CylinderMesh.new()
	unbound_disc.top_radius = 3.15
	unbound_disc.bottom_radius = 3.15
	unbound_disc.height = 0.04
	unbound_disc.radial_segments = 32

	var unbound_mat := ShaderMaterial.new()
	unbound_mat.shader = tarn_shader
	unbound_mat.set_shader_parameter(&"ripple_normal", ripple_tex)
	unbound_mat.set_shader_parameter(&"peat_water_color", Color(0.024, 0.038, 0.050))
	unbound_mat.set_shader_parameter(&"overcast_reflect_color", Color(0.56, 0.64, 0.70))
	unbound_mat.set_shader_parameter(&"glamour_intensity", 0.0)
	unbound_mat.set_shader_parameter(&"ripple_strength", 0.06)

	var unbound_mi := MeshInstance3D.new()
	unbound_mi.name = "HonestOvercastWaterSwatch"
	unbound_mi.mesh = unbound_disc
	unbound_mi.material_override = unbound_mat
	unbound_mi.position = pool_center
	unbound_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(unbound_mi)

	var rib_mat: ShaderMaterial = _create_basalt_material(0.36, 0.72)
	var ring_count: int = 12
	for r_idx: int in range(ring_count):
		var ang: float = (TAU * float(r_idx)) / float(ring_count)
		var rad: float = 3.15 + sin(float(r_idx) * 2.1) * 0.14
		var rib := MeshInstance3D.new()
		rib.name = "TarnBreakwaterRib_%02d" % r_idx
		rib.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(1.25, 0.44, 0.78), 9, 910 + r_idx, 0.40)
		rib.material_override = rib_mat
		rib.position = Vector3(pool_center.x + cos(ang) * rad, WATER_LEVEL + 0.02, pool_center.z + sin(ang) * rad)
		rib.rotation.y = -ang + PI * 0.5
		add_child(rib)


# ---------------------------------------------------------------------------
# 5. Sculpted Dark Basalt Promontory (Dappled Sea-Lichen + Wet Rim) & Boulders
# ---------------------------------------------------------------------------

func _create_basalt_material(lichen_strength: float = 0.34, rock_brightness: float = 0.62) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = load("res://src/shaders/triplanar_basalt_moss_wet.gdshader") as Shader
	mat.set_shader_parameter(&"rock_albedo_height", load("res://assets/textures/pbr/dry_basalt/albedo_height.png") as Texture2D)
	mat.set_shader_parameter(&"rock_normal_rough", load("res://assets/textures/pbr/dry_basalt/normal_roughness.png") as Texture2D)
	mat.set_shader_parameter(&"moss_albedo_height", load("res://assets/textures/pbr/heather_moss/albedo_height.png") as Texture2D)
	mat.set_shader_parameter(&"moss_normal_rough", load("res://assets/textures/pbr/heather_moss/normal_roughness.png") as Texture2D)
	mat.set_shader_parameter(&"uv_scale", 0.44)
	mat.set_shader_parameter(&"rock_brightness", rock_brightness)
	mat.set_shader_parameter(&"rock_tint", Color(0.76, 0.82, 0.88))
	mat.set_shader_parameter(&"moss_strength", 0.68)
	mat.set_shader_parameter(&"lichen_strength", lichen_strength)
	mat.set_shader_parameter(&"lichen_color", Color(0.62, 0.67, 0.58))
	mat.set_shader_parameter(&"wet_band_height", 0.44)
	return mat


func _build_basalt_promontory_and_rocks() -> void:
	var root := Node3D.new()
	root.name = "BasaltPromontoryAndRocks"
	add_child(root)

	# Promontory material carries crisper dry pale-lichen Mantle cue (+22% luminance)
	var prom_mat: ShaderMaterial = _create_basalt_material(0.58, 0.72)
	var boulder_mat: ShaderMaterial = _create_basalt_material(0.28, 0.52)

	# Two-tier stepped basalt promontory jutting directly into the open dark peat tarn (X +7..+13.5)
	# Tier 1: Lower Basalt Rim (top ~+0.68m, lower half splashed/slick right in WATER_LEVEL=0.36)
	var lower_slab := MeshInstance3D.new()
	lower_slab.name = "LowerBasaltRim"
	lower_slab.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(3.2, 0.92, 2.6), 14, 101, 0.88)
	lower_slab.material_override = prom_mat
	lower_slab.position = Vector3(11.8, -0.18, -0.8)
	root.add_child(lower_slab)

	# Tier 2: Upper Dry Shelf (top ~+1.72m, crisp +1.0m Mantle step crowned with organic sea-lichen)
	var upper_slab := MeshInstance3D.new()
	upper_slab.name = "UpperDryBasaltShelf"
	upper_slab.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(3.0, 1.38, 2.8), 14, 202, 0.90)
	upper_slab.material_override = prom_mat
	upper_slab.position = Vector3(7.9, 0.45, -0.6)
	root.add_child(upper_slab)

	var step_stone := MeshInstance3D.new()
	step_stone.name = "BasaltStepShoulder"
	step_stone.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(1.9, 0.96, 1.6), 12, 303, 0.74)
	step_stone.material_override = prom_mat
	step_stone.position = Vector3(9.8, 0.16, 1.4)
	root.add_child(step_stone)

	# Half-submerged shoreline skerry rocks breaking the mirror-dark peat tarn water
	var skerry_a := MeshInstance3D.new()
	skerry_a.name = "WetTarnSkerryA"
	skerry_a.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(1.5, 0.68, 1.2), 10, 411, 0.35)
	skerry_a.material_override = boulder_mat
	skerry_a.position = Vector3(15.2, 0.16, -2.6)
	root.add_child(skerry_a)

	var skerry_b := MeshInstance3D.new()
	skerry_b.name = "WetTarnSkerryB"
	skerry_b.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(1.2, 0.58, 1.0), 10, 412, 0.25)
	skerry_b.material_override = boulder_mat
	skerry_b.position = Vector3(14.0, 0.18, 2.0)
	root.add_child(skerry_b)

	# Grounded moorland & shoreline boulders sunk 32% into terrain
	var boulder_specs: Array[BoulderSpec] = [
		BoulderSpec.new(Vector2(4.5, 3.0), Vector3(1.4, 0.85, 1.2), 0.4, 11),
		BoulderSpec.new(Vector2(5.8, -3.5), Vector3(1.8, 1.05, 1.3), 1.1, 12),
		BoulderSpec.new(Vector2(11.6, -5.2), Vector3(1.6, 0.85, 1.2), 2.2, 13),
		BoulderSpec.new(Vector2(-2.2, 5.4), Vector3(1.3, 0.72, 1.0), 0.7, 14),
		BoulderSpec.new(Vector2(-12.5, 4.5), Vector3(2.1, 1.25, 1.7), 1.8, 15),
		BoulderSpec.new(Vector2(-16.0, -9.5), Vector3(2.6, 1.65, 2.0), 0.2, 16),
		BoulderSpec.new(Vector2(-2.5, -10.5), Vector3(2.2, 1.35, 1.6), 2.6, 17),
		BoulderSpec.new(Vector2(9.2, 6.2), Vector3(1.6, 0.80, 1.2), 1.5, 18),
		BoulderSpec.new(Vector2(-14.0, 11.5), Vector3(1.9, 1.05, 1.5), 0.9, 19),
		BoulderSpec.new(Vector2(2.2, -16.0), Vector3(3.0, 1.80, 2.2), 2.0, 20),
	]
	for idx: int in range(boulder_specs.size()):
		var spec: BoulderSpec = boulder_specs[idx]
		var y: float = _sample_height(spec.pos.x, spec.pos.y)
		var b := MeshInstance3D.new()
		b.name = "BasaltBoulder_%02d" % idx
		b.mesh = OrganicMeshKit.create_sculpted_rock_mesh(spec.ext, 10, spec.seed_val, 0.20)
		b.material_override = boulder_mat
		b.position = Vector3(spec.pos.x, y - spec.ext.y * 0.34, spec.pos.y)
		b.rotation.y = spec.rot
		root.add_child(b)

	# Pale weathered quartz White-Stone Perimeter markers (subtle +25% luminance, not neon white)
	var quartz_mat := StandardMaterial3D.new()
	quartz_mat.albedo_texture = load("res://assets/textures/pbr/dry_basalt/raw/albedo.png") as Texture2D
	quartz_mat.normal_enabled = true
	quartz_mat.normal_texture = load("res://assets/textures/pbr/dry_basalt/raw/normal_gl.png") as Texture2D
	quartz_mat.albedo_color = Color(0.76, 0.74, 0.68)
	quartz_mat.roughness = 0.90

	var white_stone_pts: PackedVector2Array = PackedVector2Array([
		Vector2(3.0, -5.8),
		Vector2(3.8, -2.8),
		Vector2(4.0, 2.0),
		Vector2(5.1, 5.1),
		Vector2(6.9, 7.8),
	])
	for idx: int in range(white_stone_pts.size()):
		var wp: Vector2 = white_stone_pts[idx]
		var wy: float = _sample_height(wp.x, wp.y)
		var ws := MeshInstance3D.new()
		ws.name = "WhiteBoundaryStone_%02d" % idx
		ws.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(0.38, 0.48, 0.34), 8, 500 + idx, 0.12)
		ws.material_override = quartz_mat
		ws.position = Vector3(wp.x, wy + 0.12, wp.y)
		ws.rotation.y = float(idx) * 1.1
		root.add_child(ws)


# ---------------------------------------------------------------------------
# 6. Grounded Old Mairi's Croft Hearth (Rugged Stone, Timber Door, Iron Kettle, 2500K AreaLight3D)
# ---------------------------------------------------------------------------

func _build_croft_hearth_corner() -> void:
	var croft := Node3D.new()
	croft.name = "CroftHearthCorner"
	var base_y: float = _sample_height(-8.0, -4.0)
	croft.position = Vector3(-8.0, base_y - 0.12, -4.0)
	croft.rotation_degrees = Vector3(0.0, 22.0, 0.0)
	add_child(croft)

	var wall_mat := ShaderMaterial.new()
	wall_mat.shader = load("res://src/shaders/triplanar_basalt_moss_wet.gdshader") as Shader
	wall_mat.set_shader_parameter(&"rock_albedo_height", load("res://assets/textures/pbr/weathered_stone/albedo_height.png") as Texture2D)
	wall_mat.set_shader_parameter(&"rock_normal_rough", load("res://assets/textures/pbr/weathered_stone/normal_roughness.png") as Texture2D)
	wall_mat.set_shader_parameter(&"moss_albedo_height", load("res://assets/textures/pbr/heather_moss/albedo_height.png") as Texture2D)
	wall_mat.set_shader_parameter(&"moss_normal_rough", load("res://assets/textures/pbr/heather_moss/normal_roughness.png") as Texture2D)
	wall_mat.set_shader_parameter(&"uv_scale", 0.52)
	wall_mat.set_shader_parameter(&"rock_brightness", 0.64)
	wall_mat.set_shader_parameter(&"rock_tint", Color(0.84, 0.80, 0.74))
	wall_mat.set_shader_parameter(&"moss_threshold", 0.60)
	wall_mat.set_shader_parameter(&"moss_strength", 0.58)
	wall_mat.set_shader_parameter(&"lichen_strength", 0.18)
	wall_mat.set_shader_parameter(&"local_water_override", -100.0)

	var timber_mat := StandardMaterial3D.new()
	timber_mat.albedo_texture = load("res://assets/textures/pbr/wet_peat/raw/albedo.png") as Texture2D
	timber_mat.normal_enabled = true
	timber_mat.normal_texture = load("res://assets/textures/pbr/wet_peat/raw/normal_gl.png") as Texture2D
	timber_mat.albedo_color = Color(0.26, 0.18, 0.13)
	timber_mat.roughness = 0.88

	var iron_mat := StandardMaterial3D.new()
	iron_mat.albedo_color = Color(0.11, 0.11, 0.12)
	iron_mat.metallic = 0.65
	iron_mat.roughness = 0.58

	var wall_parts: Array[WallPart] = [
		WallPart.new("BackWall", Vector3(5.6, 3.25, 0.68), Vector3(0.0, 1.48, -2.1)),
		WallPart.new("SideWallWest", Vector3(0.68, 3.25, 4.5), Vector3(-2.5, 1.48, 0.0)),
		WallPart.new("FrontLeftPillar", Vector3(1.85, 3.25, 0.68), Vector3(-1.85, 1.48, 2.0)),
		WallPart.new("FrontRightPillar", Vector3(2.25, 3.25, 0.68), Vector3(1.65, 1.48, 2.0)),
		WallPart.new("DoorLintelStone", Vector3(1.65, 1.05, 0.70), Vector3(-0.2, 2.58, 2.0)),
		WallPart.new("EastWallLower", Vector3(0.68, 1.25, 4.5), Vector3(2.5, 0.48, 0.0)),
		WallPart.new("EastWallUpper", Vector3(0.68, 1.15, 4.5), Vector3(2.5, 2.55, 0.0)),
		WallPart.new("EastWallPostN", Vector3(0.68, 1.25, 1.45), Vector3(2.5, 1.5, -1.5)),
		WallPart.new("EastWallPostS", Vector3(0.68, 1.25, 1.45), Vector3(2.5, 1.5, 1.5)),
		WallPart.new("ChimneyStack", Vector3(1.22, 2.35, 1.22), Vector3(-2.35, 3.75, -0.4)),
		# Interior stone fireplace cheeks framing the hearth fire visibly through the open doorway!
		WallPart.new("HearthCheekLeft", Vector3(0.75, 1.65, 0.55), Vector3(-1.65, 0.80, -1.15)),
		WallPart.new("HearthCheekRight", Vector3(0.75, 1.65, 0.55), Vector3(-1.65, 0.80, 0.35)),
		WallPart.new("HearthMantel", Vector3(0.82, 0.38, 2.15), Vector3(-1.62, 1.72, -0.40)),
		WallPart.new("HearthStoneFloor", Vector3(5.2, 0.32, 4.3), Vector3(0.0, -0.06, 0.0)),
	]
	for wp: WallPart in wall_parts:
		var b := BoxMesh.new()
		b.size = wp.size
		var mi := MeshInstance3D.new()
		mi.name = wp.name
		mi.mesh = b
		mi.material_override = wall_mat
		mi.position = wp.pos
		croft.add_child(mi)

	# Heavy timber doorway frame & half-open weathered wooden door
	var door_parts: Array[WallPart] = [
		WallPart.new("TimberDoorLintel", Vector3(1.78, 0.22, 0.78), Vector3(-0.2, 2.08, 2.0)),
		WallPart.new("DoorJambLeft", Vector3(0.16, 2.12, 0.74), Vector3(-0.95, 1.04, 2.0)),
		WallPart.new("DoorJambRight", Vector3(0.16, 2.12, 0.74), Vector3(0.55, 1.04, 2.0)),
		WallPart.new("WindowSillTimber", Vector3(0.78, 0.14, 1.48), Vector3(2.52, 1.04, 0.0)),
		WallPart.new("WindowMullionV", Vector3(0.16, 0.98, 0.08), Vector3(2.52, 1.52, 0.0)),
		WallPart.new("WindowMullionH", Vector3(0.16, 0.08, 1.28), Vector3(2.52, 1.52, 0.0)),
		WallPart.new("RoofRidgeBeam", Vector3(6.6, 0.26, 0.26), Vector3(0.0, 4.18, 0.0)),
	]
	for dp: WallPart in door_parts:
		var db := BoxMesh.new()
		db.size = dp.size
		var dmi := MeshInstance3D.new()
		dmi.name = dp.name
		dmi.mesh = db
		dmi.material_override = timber_mat
		dmi.position = dp.pos
		croft.add_child(dmi)

	# Half-open timber plank door angled inward for lived-in sanctuary warmth
	var door_panel := MeshInstance3D.new()
	door_panel.name = "OpenTimberDoor"
	var dp_box := BoxMesh.new()
	dp_box.size = Vector3(1.22, 1.98, 0.10)
	door_panel.mesh = dp_box
	door_panel.material_override = timber_mat
	door_panel.position = Vector3(0.16, 1.02, 1.48)
	door_panel.rotation_degrees = Vector3(0.0, 52.0, 0.0)
	croft.add_child(door_panel)

	# Mossy weathered turf-thatch pitched roof with overhanging timber eaves
	var roof_mat := ShaderMaterial.new()
	roof_mat.shader = load("res://src/shaders/triplanar_basalt_moss_wet.gdshader") as Shader
	roof_mat.set_shader_parameter(&"rock_albedo_height", load("res://assets/textures/pbr/heather_moss/albedo_height.png") as Texture2D)
	roof_mat.set_shader_parameter(&"rock_normal_rough", load("res://assets/textures/pbr/heather_moss/normal_roughness.png") as Texture2D)
	roof_mat.set_shader_parameter(&"moss_albedo_height", load("res://assets/textures/pbr/heather_moss/albedo_height.png") as Texture2D)
	roof_mat.set_shader_parameter(&"moss_normal_rough", load("res://assets/textures/pbr/heather_moss/normal_roughness.png") as Texture2D)
	roof_mat.set_shader_parameter(&"uv_scale", 0.65)
	roof_mat.set_shader_parameter(&"rock_brightness", 0.54)
	roof_mat.set_shader_parameter(&"rock_tint", Color(0.66, 0.68, 0.56))
	roof_mat.set_shader_parameter(&"lichen_strength", 0.08)
	roof_mat.set_shader_parameter(&"local_water_override", -100.0)

	for side_sign: float in [-1.0, 1.0]:
		var rbox := BoxMesh.new()
		rbox.size = Vector3(6.5, 0.36, 3.15)
		var rmi := MeshInstance3D.new()
		rmi.name = "RoofSlope_%d" % int(side_sign)
		rmi.mesh = rbox
		rmi.material_override = roof_mat
		rmi.position = Vector3(0.0, 3.52, side_sign * 1.15)
		rmi.rotation_degrees = Vector3(side_sign * 27.0, 0.0, 0.0)
		croft.add_child(rmi)

		var eave := MeshInstance3D.new()
		var ebox := BoxMesh.new()
		ebox.size = Vector3(6.6, 0.16, 0.14)
		eave.mesh = ebox
		eave.material_override = timber_mat
		eave.position = Vector3(0.0, 2.86, side_sign * 2.52)
		croft.add_child(eave)

	# Grounded stone foundation anchor boulders around croft walls (eliminates boxy ground seam!)
	var anchor_mat: ShaderMaterial = _create_basalt_material(0.22, 0.48)
	var anchor_pts: Array[Vector3] = [
		Vector3(-2.65, 0.12, 2.15),
		Vector3(-1.35, 0.08, 2.32),
		Vector3(1.15, 0.10, 2.30),
		Vector3(2.65, 0.14, 2.10),
		Vector3(2.75, 0.10, 0.70),
		Vector3(2.72, 0.12, -1.15),
		Vector3(-2.72, 0.14, 0.65),
	]
	for a_idx: int in range(anchor_pts.size()):
		var ab := MeshInstance3D.new()
		ab.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(0.55, 0.36, 0.48), 8, 910 + a_idx, 0.18)
		ab.material_override = anchor_mat
		ab.position = anchor_pts[a_idx]
		ab.rotation.y = float(a_idx) * 1.3
		croft.add_child(ab)

	# Glowing peat-ember hearth + hanging iron cauldron inside fireplace
	var ember_mat := StandardMaterial3D.new()
	ember_mat.albedo_color = Color(0.22, 0.06, 0.02)
	ember_mat.emission_enabled = true
	ember_mat.emission = Color(1.0, 0.42, 0.08)
	ember_mat.emission_energy_multiplier = 4.2
	ember_mat.roughness = 0.92

	var embers := MeshInstance3D.new()
	embers.name = "PeatEmberBed"
	embers.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(0.48, 0.18, 0.56), 8, 777, 0.25)
	embers.material_override = ember_mat
	embers.position = Vector3(-1.55, 0.18, -0.40)
	croft.add_child(embers)

	var pot_glb: Node3D = GlbAssetKit.build_calibrated_hearth_pot(true)
	if pot_glb != null:
		pot_glb.name = "HearthIronPot"
		pot_glb.position = Vector3(-1.35, 0.24, -0.35)
		croft.add_child(pot_glb)
	else:
		var pot := MeshInstance3D.new()
		pot.name = "HearthIronPot"
		var pot_sph := SphereMesh.new()
		pot_sph.radius = 0.26
		pot_sph.height = 0.42
		pot.mesh = pot_sph
		pot.material_override = iron_mat
		pot.position = Vector3(-1.52, 0.58, -0.40)
		croft.add_child(pot)

	# Split interactive hearth props + Old Mairi under warm 2500K Hearth Amber lighting (M2.2b Look-Dev)
	var bellows_glb: Node3D = GlbAssetKit.build_calibrated_hearth_bellows()
	if bellows_glb != null:
		bellows_glb.position = Vector3(-0.72, 0.08, 0.28)
		bellows_glb.rotation_degrees = Vector3(0.0, 42.0, 0.0)
		croft.add_child(bellows_glb)

	var bench_mi := MeshInstance3D.new()
	bench_mi.name = "HearthIngredientBench"
	var bench_box := BoxMesh.new()
	bench_box.size = Vector3(1.18, 0.52, 0.68)
	bench_mi.mesh = bench_box
	bench_mi.material_override = timber_mat
	bench_mi.position = Vector3(0.55, 0.26, 2.75)
	croft.add_child(bench_mi)

	var dishes_glb: Node3D = GlbAssetKit.build_calibrated_hearth_dishes()
	if dishes_glb != null:
		dishes_glb.position = Vector3(0.32, 0.52, 2.72)
		dishes_glb.rotation_degrees = Vector3(0.0, -32.0, 0.0)
		croft.add_child(dishes_glb)

	var mairi_glb: Node3D = GlbAssetKit.build_calibrated_old_mairi()
	if mairi_glb != null:
		mairi_glb.position = Vector3(-0.45, 0.06, 2.55)
		mairi_glb.rotation_degrees = Vector3(0.0, 145.0, 0.0)
		croft.add_child(mairi_glb)

	# Outdoor hearth-porch cauldron + bellows exhibit on/beside bench so Shot 5 inspects all 4 Hearth assets cleanly!
	var porch_pot: Node3D = GlbAssetKit.build_calibrated_hearth_pot(true)
	if porch_pot != null:
		porch_pot.position = Vector3(-1.35, 0.08, 2.65)
		croft.add_child(porch_pot)

	var porch_bellows: Node3D = GlbAssetKit.build_calibrated_hearth_bellows()
	if porch_bellows != null:
		porch_bellows.position = Vector3(0.92, 0.52, 2.78)
		porch_bellows.rotation_degrees = Vector3(0.0, 138.0, 0.0)
		croft.add_child(porch_bellows)

	# Glowing leaded cottage window pane (HDR warm amber beacon)
	var win_mat := StandardMaterial3D.new()
	win_mat.albedo_color = Color(1.0, 0.68, 0.28)
	win_mat.emission_enabled = true
	win_mat.emission = Color(1.0, 0.60, 0.20)
	win_mat.emission_energy_multiplier = 2.5
	win_mat.roughness = 0.25

	var win_mesh := BoxMesh.new()
	win_mesh.size = Vector3(0.10, 0.96, 1.24)
	var window_pane := MeshInstance3D.new()
	window_pane.name = "AmberWindowGlow"
	window_pane.mesh = win_mesh
	window_pane.material_override = win_mat
	window_pane.position = Vector3(2.46, 1.52, 0.0)
	croft.add_child(window_pane)

	# Godot 4.7 Native AreaLight3D — Warm 2500K Hearth Light slicing out of doorway & window into mist
	var door_area := AreaLight3D.new()
	door_area.name = "HearthDoorAreaLight"
	door_area.position = Vector3(-0.2, 1.32, 1.78)
	door_area.rotation_degrees = Vector3(-14.0, 180.0, 0.0)
	door_area.area_size = Vector2(1.25, 1.75)
	door_area.area_range = 16.0
	door_area.light_color = Color(1.0, 0.60, 0.24)
	door_area.light_energy = 8.2
	door_area.light_volumetric_fog_energy = 6.0
	door_area.shadow_enabled = true
	croft.add_child(door_area)

	var win_area := AreaLight3D.new()
	win_area.name = "CroftWindowAreaLight"
	win_area.position = Vector3(2.85, 1.52, 0.0)
	win_area.rotation_degrees = Vector3(-8.0, -90.0, 0.0)
	win_area.area_size = Vector2(1.2, 0.9)
	win_area.area_range = 14.0
	win_area.light_color = Color(1.0, 0.64, 0.26)
	win_area.light_energy = 6.8
	win_area.light_volumetric_fog_energy = 5.4
	win_area.shadow_enabled = false
	croft.add_child(win_area)

	# Shadow-free interior warm bounce (avoids 6-face cubemap shadow overhead while keeping cozy firelight!)
	var fire_fill := OmniLight3D.new()
	fire_fill.name = "InteriorFireFill"
	fire_fill.position = Vector3(-1.15, 0.98, -0.35)
	fire_fill.light_color = Color(1.0, 0.54, 0.18)
	fire_fill.light_energy = 4.5
	fire_fill.light_volumetric_fog_energy = 3.0
	fire_fill.omni_range = 8.0
	fire_fill.shadow_enabled = false
	croft.add_child(fire_fill)


# ---------------------------------------------------------------------------
# 7. Lush Wind-Bent MultiMesh Ecology & Caledonian Scots Pines (Layers 3-5)
# ---------------------------------------------------------------------------

func _create_foliage_material(
	albedo_path: String,
	normal_path: String,
	tint_base: Color,
	tint_tip: Color,
	wind_strength: float
) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = load("res://src/shaders/bent_normal_foliage.gdshader") as Shader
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
	return mat


func _build_ecological_foliage_and_pines() -> void:
	var eco_root := Node3D.new()
	eco_root.name = "EcologicalFoliageAndPines"
	add_child(eco_root)

	var rng := RandomNumberGenerator.new()
	rng.seed = 20261214

	# --- Layer 3: Lush Continuous Highland Heather & Sedge Carpet (~4,600 overlapping clusters) ---
	# Focused densely across the playable foreground/midground (-26..+24, -18..+24) so far hills don't polka-dot!
	var heather_transforms: Array[Transform3D] = []
	var heather_colors: Array[Color] = []
	for _i: int in range(12000):
		var wx: float = rng.randf_range(-24.0, 22.0)
		var wz: float = rng.randf_range(-16.0, 24.0)
		if Vector2(wx + 8.0, wz + 4.0).length() < 3.6:
			continue
		if Vector2(wx + 30.0, wz - 26.0).length() < 5.5:
			continue
		if Vector2(wx - 9.8, wz + 0.5).length() < 5.4:
			continue # Keep basalt promontory slabs & shoreline clear
		if _sheep_trail_distance(wx, wz) < 1.35:
			continue
		var h: float = _sample_height(wx, wz)
		if h < WATER_LEVEL + 0.32 or h > 6.8:
			continue
		var n: Vector3 = _sample_normal(wx, wz)
		if n.y < 0.78:
			continue
		var clump: float = sin(wx * 0.22 + 0.6) * cos(wz * 0.20 - 0.4) + sin((wx + wz) * 0.31) * 0.45
		if clump < -0.55 and rng.randf() < 0.65:
			continue

		var sc_xz: float = rng.randf_range(0.88, 1.62)
		var sc_y: float = rng.randf_range(0.72, 1.36)
		var yaw: float = rng.randf_range(0.0, TAU)
		var b := Basis(Vector3.UP, yaw)
		b = Basis(Vector3(-0.52, 0.0, 0.85).normalized(), rng.randf_range(0.05, 0.16)) * b
		b = b.scaled(Vector3(sc_xz, sc_y, sc_xz))
		heather_transforms.append(Transform3D(b, Vector3(wx, h - 0.06, wz)))

		var shade: float = rng.randf_range(0.84, 1.14)
		heather_colors.append(Color(shade, shade, shade, 1.0))
		if heather_transforms.size() >= 4600:
			break

	var heather_mm := MultiMesh.new()
	heather_mm.transform_format = MultiMesh.TRANSFORM_3D
	heather_mm.use_colors = true
	heather_mm.mesh = OrganicMeshKit.create_foliage_tuft_mesh(1.12, 0.76, 3, 18.0)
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
		Color(0.86, 0.90, 0.78),
		Color(1.26, 1.22, 1.18),
		0.14
	)
	heather_mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	heather_mmi.visibility_range_end = 44.0
	heather_mmi.visibility_range_end_margin = 10.0
	eco_root.add_child(heather_mmi)

	# --- Layer 4: Bog Reeds & Bracken Ferns MultiMesh (Dense Tarn Mire Margin + Croft/Boulder Seams) ---
	var reed_transforms: Array[Transform3D] = []
	var reed_colors: Array[Color] = []
	for _i: int in range(6500):
		var wx: float = rng.randf_range(-14.0, 30.0)
		var wz: float = rng.randf_range(-18.0, 16.0)
		if _sheep_trail_distance(wx, wz) < 1.35:
			continue
		if Vector2(wx - 10.0, wz + 0.6).length() < 4.8:
			continue # Keep basalt promontory slabs & water sightline clear
		var h: float = _sample_height(wx, wz)
		if h < WATER_LEVEL - 0.12 or h > WATER_LEVEL + 0.95:
			continue
		var sc: float = rng.randf_range(0.82, 1.48)
		var yaw: float = rng.randf_range(0.0, TAU)
		var b := Basis(Vector3.UP, yaw).scaled(Vector3(sc, sc * rng.randf_range(0.92, 1.28), sc))
		reed_transforms.append(Transform3D(b, Vector3(wx, h - 0.08, wz)))
		var sh: float = rng.randf_range(0.85, 1.14)
		reed_colors.append(Color(sh, sh, sh, 1.0))
		if reed_transforms.size() >= 1350:
			break

	# Add lush bracken/fern seam-dressing tufts around Old Mairi's croft foundation & backlit Shot 2 zone
	var seam_spots: Array[Vector2] = [
		Vector2(-10.5, -2.0), Vector2(-9.6, -1.5), Vector2(-6.2, -1.6), Vector2(-5.4, -2.5),
		Vector2(-5.2, -5.2), Vector2(-10.8, -5.5), Vector2(-4.2, 4.2), Vector2(-3.4, 3.8),
		Vector2(-5.0, 3.0), Vector2(5.2, 1.8), Vector2(5.8, -2.4), Vector2(9.2, 3.4),
	]
	for sp: Vector2 in seam_spots:
		for _k: int in range(4):
			var jx: float = sp.x + rng.randf_range(-0.9, 0.9)
			var jz: float = sp.y + rng.randf_range(-0.9, 0.9)
			var jy: float = _sample_height(jx, jz)
			var jsc: float = rng.randf_range(0.75, 1.15)
			var jb := Basis(Vector3.UP, rng.randf_range(0.0, TAU)).scaled(Vector3(jsc, jsc, jsc))
			reed_transforms.append(Transform3D(jb, Vector3(jx, jy - 0.08, jz)))
			reed_colors.append(Color(0.95, 0.98, 0.92, 1.0))

	var reed_mm := MultiMesh.new()
	reed_mm.transform_format = MultiMesh.TRANSFORM_3D
	reed_mm.use_colors = true
	reed_mm.mesh = OrganicMeshKit.create_foliage_tuft_mesh(1.18, 1.24, 3, 14.0)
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
		Color(0.80, 0.88, 0.72),
		Color(1.22, 1.18, 1.02),
		0.16
	)
	reed_mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	reed_mmi.visibility_range_end = 56.0
	reed_mmi.visibility_range_end_margin = 10.0
	eco_root.add_child(reed_mmi)

	# --- Layer 5: Gnarled Leeward Caledonian Scots Pines (>= 2.8m clean lower trunk) ---
	var bark_mat := StandardMaterial3D.new()
	bark_mat.albedo_texture = load("res://assets/textures/pbr/dry_basalt/raw/albedo.png") as Texture2D
	bark_mat.normal_enabled = true
	bark_mat.normal_texture = load("res://assets/textures/pbr/dry_basalt/raw/normal_gl.png") as Texture2D
	bark_mat.albedo_color = Color(0.58, 0.36, 0.25)
	bark_mat.roughness = 0.88
	bark_mat.uv1_scale = Vector3(2.0, 5.0, 2.0)

	var pine_canopy_mat: ShaderMaterial = _create_foliage_material(
		"res://assets/textures/foliage/scots_pine_bough_albedo.png",
		"res://assets/textures/foliage/scots_pine_bough_normal.png",
		Color(0.62, 0.74, 0.64),
		Color(1.06, 1.14, 1.04),
		0.08
	)
	pine_canopy_mat.set_shader_parameter(&"normal_up_blend", 0.60)
	pine_canopy_mat.set_shader_parameter(&"root_ao_strength", 0.22)

	var pine_mesh_wind: Mesh = GlbAssetKit.extract_calibrated_pine_mesh(GlbAssetKit.PATH_PINE_WINDBENT)
	var pine_mesh_tall: Mesh = GlbAssetKit.extract_calibrated_pine_mesh(GlbAssetKit.PATH_PINE_TALL)
	var canopy_mesh: ArrayMesh = OrganicMeshKit.create_pine_canopy_cluster_mesh(2.85)
	var pine_specs: Array[PineSpec] = [
		PineSpec.new(Vector2(-13.5, -6.5), 8.4, 1.15, 801),
		PineSpec.new(Vector2(-11.2, -11.5), 9.2, 1.35, 802),
		PineSpec.new(Vector2(-17.0, -1.8), 7.6, 1.05, 803),
		PineSpec.new(Vector2(-15.5, 4.2), 8.8, 1.25, 804),
		PineSpec.new(Vector2(-5.5, -13.0), 7.9, 1.10, 805),
		PineSpec.new(Vector2(-19.5, -14.0), 10.2, 1.45, 806),
		PineSpec.new(Vector2(-1.5, -16.5), 8.6, 1.20, 807),
		PineSpec.new(Vector2(-13.8, 13.5), 7.2, 1.15, 808),
		PineSpec.new(Vector2(-21.5, 8.5), 8.5, 1.20, 809),
		PineSpec.new(Vector2(-8.2, -17.5), 9.4, 1.30, 810),
	]
	for idx: int in range(pine_specs.size()):
		var ps: PineSpec = pine_specs[idx]
		var py: float = _sample_height(ps.pos.x, ps.pos.y)

		var tree := Node3D.new()
		tree.name = "ScotsPine_%02d" % idx
		tree.position = Vector3(ps.pos.x, py, ps.pos.y)
		eco_root.add_child(tree)

		var trunk := MeshInstance3D.new()
		var chosen_mesh: Mesh = pine_mesh_wind if (idx % 2 == 0) else pine_mesh_tall
		if chosen_mesh != null:
			var ref_h: float = 9.0 if (idx % 2 == 0) else 9.6
			var sy: float = ps.height / ref_h
			trunk.mesh = chosen_mesh
			trunk.scale = Vector3(sy, sy, sy)
			trunk.rotation.y = float(idx) * 2.39996
		else:
			trunk.mesh = OrganicMeshKit.create_gnarled_trunk_mesh(ps.height, 0.30, 0.08, Vector2(0.85, 0.52), ps.lean, ps.seed_val)
			trunk.material_override = bark_mat
		tree.add_child(trunk)

		var crown_offsets: Array[Vector3] = [
			Vector3(0.0, ps.height * 0.90, 0.0),
			Vector3(1.45, ps.height * 0.78, 0.75),
			Vector3(-1.35, ps.height * 0.80, -0.75),
			Vector3(0.65, ps.height * 0.68, -1.20),
			Vector3(-0.75, ps.height * 0.66, 1.15),
		]
		var crown_scales: PackedFloat32Array = [1.26, 1.08, 1.02, 0.95, 0.88]
		for c_idx: int in range(crown_offsets.size()):
			var crown := MeshInstance3D.new()
			crown.mesh = canopy_mesh
			crown.material_override = pine_canopy_mat
			crown.position = crown_offsets[c_idx]
			crown.rotation.y = float(idx * 3 + c_idx) * 1.15
			crown.scale = Vector3.ONE * crown_scales[c_idx]
			tree.add_child(crown)


func _build_m22b_hero_showcase() -> void:
	var showcase := Node3D.new()
	showcase.name = "M22bHeroShowcase"
	add_child(showcase)

	# 1. Wayfarer overlooking the moor trail from Arrival Ridge (Shot 1)
	var wayfarer: Node3D = GlbAssetKit.build_calibrated_wayfarer()
	if wayfarer != null:
		var wy: float = _sample_height(-7.2, 11.4)
		wayfarer.position = Vector3(-7.2, wy, 11.4)
		wayfarer.rotation_degrees = Vector3(0.0, -34.0, 0.0)
		showcase.add_child(wayfarer)

	# 2. Highland Sheep flock grazing near the moor trail (Shot 1)
	var sheep_spots: Array[Vector3] = [
		Vector3(-2.6, 0.0, 8.6),
		Vector3(-0.8, 0.0, 7.2),
		Vector3(1.1, 0.0, 9.0),
	]
	for s_idx: int in range(sheep_spots.size()):
		var sh: Node3D = GlbAssetKit.build_calibrated_sheep()
		if sh != null:
			var sp: Vector3 = sheep_spots[s_idx]
			sh.position = Vector3(sp.x, _sample_height(sp.x, sp.z), sp.z)
			sh.rotation_degrees = Vector3(0.0, 58.0 + float(s_idx) * 38.0, 0.0)
			showcase.add_child(sh)

	# 3. Wind-bent Highland Rowan with scarlet berries & bent-normal canopy in Caledonian grove (Shot 4)
	var rowan: Node3D = GlbAssetKit.build_calibrated_rowan()
	if rowan != null:
		var rx: float = -14.2
		var rz: float = 0.6
		rowan.position = Vector3(rx, _sample_height(rx, rz), rz)
		rowan.rotation_degrees = Vector3(0.0, 24.0, 0.0)
		showcase.add_child(rowan)

	# 4. Carved Dry-Stone Cairn (triplanar_basalt_moss_wet.gdshader) on dry basalt shoulder (Shot 2)
	var cairn: Node3D = GlbAssetKit.build_calibrated_cairn()
	if cairn != null:
		cairn.position = Vector3(7.4, 1.62, 1.55)
		cairn.rotation_degrees = Vector3(0.0, 145.0, 0.0)
		showcase.add_child(cairn)

	# 5. Kelpie water-horse rising beside the wet basalt promontory rim (Shot 2 & Shot 3)
	var kelpie: Node3D = GlbAssetKit.build_calibrated_kelpie()
	if kelpie != null:
		kelpie.position = Vector3(13.2, WATER_LEVEL - 0.55, -2.6)
		kelpie.rotation_degrees = Vector3(0.0, 52.0, 0.0)
		showcase.add_child(kelpie)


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

	var m_grey := StandardMaterial3D.new()
	m_grey.albedo_color = Color(0.18, 0.18, 0.18)
	m_grey.roughness = 0.90
	m_grey.metallic = 0.0

	var m_basalt := StandardMaterial3D.new()
	m_basalt.albedo_texture = load("res://assets/textures/pbr/dry_basalt/raw/albedo.png") as Texture2D
	m_basalt.normal_enabled = true
	m_basalt.normal_texture = load("res://assets/textures/pbr/dry_basalt/raw/normal_gl.png") as Texture2D
	m_basalt.roughness_texture = load("res://assets/textures/pbr/dry_basalt/raw/roughness.png") as Texture2D
	m_basalt.albedo_color = Color(0.68, 0.72, 0.76)
	m_basalt.roughness = 1.0

	var m_wet := StandardMaterial3D.new()
	m_wet.albedo_texture = load("res://assets/textures/pbr/dry_basalt/raw/albedo.png") as Texture2D
	m_wet.normal_enabled = true
	m_wet.normal_texture = load("res://assets/textures/pbr/dry_basalt/raw/normal_gl.png") as Texture2D
	m_wet.albedo_color = Color(0.32, 0.35, 0.38)
	m_wet.roughness = 0.14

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

	# Front-row 4 CC0 PBR sculpted swatch slabs + tilted height-blended terrain swatch disc
	var swatch_dirs: PackedStringArray = PackedStringArray([
		"res://assets/textures/pbr/dry_basalt",
		"res://assets/textures/pbr/wet_peat",
		"res://assets/textures/pbr/heather_moss",
		"res://assets/textures/pbr/weathered_stone",
	])
	var swatch_tints: Array[Color] = [
		Color(0.76, 0.80, 0.85),
		Color(0.46, 0.43, 0.40),
		Color(0.62, 0.68, 0.58),
		Color(0.86, 0.84, 0.78),
	]
	for s_idx: int in range(swatch_dirs.size()):
		var sm := StandardMaterial3D.new()
		sm.albedo_texture = load(swatch_dirs[s_idx] + "/raw/albedo.png") as Texture2D
		sm.normal_enabled = true
		sm.normal_texture = load(swatch_dirs[s_idx] + "/raw/normal_gl.png") as Texture2D
		sm.roughness_texture = load(swatch_dirs[s_idx] + "/raw/roughness.png") as Texture2D
		sm.albedo_color = swatch_tints[s_idx]
		sm.roughness = 1.0
		var sx: float = (float(s_idx) - 1.5) * 1.25
		var slab := MeshInstance3D.new()
		slab.name = "CC0SwatchSlab_%02d" % s_idx
		slab.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(0.46, 0.22, 0.46), 8, 1200 + s_idx, 0.75)
		slab.material_override = sm
		slab.position = Vector3(sx, 0.24, 1.45)
		_calibration_rig.add_child(slab)

	var splat_img: Image = Image.create_empty(64, 64, false, Image.FORMAT_RGBA8)
	for py: int in range(64):
		for px: int in range(64):
			var u: float = float(px) / 63.0
			var w0: float = maxf(0.0, 1.0 - absf(u - 0.12) * 4.5)
			var w1: float = maxf(0.0, 1.0 - absf(u - 0.38) * 4.5)
			var w2: float = maxf(0.0, 1.0 - absf(u - 0.64) * 4.5)
			var w3: float = maxf(0.0, 1.0 - absf(u - 0.88) * 4.5)
			var wsum: float = maxf(w0 + w1 + w2 + w3, 0.001)
			splat_img.set_pixel(px, py, Color(w0 / wsum, w1 / wsum, w2 / wsum, w3 / wsum))
	var splat_tex: ImageTexture = ImageTexture.create_from_image(splat_img)

	var terrain_swatch_mat := ShaderMaterial.new()
	terrain_swatch_mat.shader = load("res://src/shaders/painterly_terrain_heightblend.gdshader") as Shader
	terrain_swatch_mat.set_shader_parameter(&"splat_map", splat_tex)
	terrain_swatch_mat.set_shader_parameter(&"layer0_albedo_height", load("res://assets/textures/pbr/heather_moss/albedo_height.png") as Texture2D)
	terrain_swatch_mat.set_shader_parameter(&"layer0_normal_rough", load("res://assets/textures/pbr/heather_moss/normal_roughness.png") as Texture2D)
	terrain_swatch_mat.set_shader_parameter(&"layer1_albedo_height", load("res://assets/textures/pbr/dry_basalt/albedo_height.png") as Texture2D)
	terrain_swatch_mat.set_shader_parameter(&"layer1_normal_rough", load("res://assets/textures/pbr/dry_basalt/normal_roughness.png") as Texture2D)
	terrain_swatch_mat.set_shader_parameter(&"layer2_albedo_height", load("res://assets/textures/pbr/wet_peat/albedo_height.png") as Texture2D)
	terrain_swatch_mat.set_shader_parameter(&"layer2_normal_rough", load("res://assets/textures/pbr/wet_peat/normal_roughness.png") as Texture2D)
	terrain_swatch_mat.set_shader_parameter(&"layer3_albedo_height", load("res://assets/textures/pbr/weathered_stone/albedo_height.png") as Texture2D)
	terrain_swatch_mat.set_shader_parameter(&"layer3_normal_rough", load("res://assets/textures/pbr/weathered_stone/normal_roughness.png") as Texture2D)
	terrain_swatch_mat.set_shader_parameter(&"uv_scale", 0.55)

	var disc := PlaneMesh.new()
	disc.size = Vector2(5.2, 1.35)
	var disc_mi := MeshInstance3D.new()
	disc_mi.name = "HeightBlendTerrainSwatch"
	disc_mi.mesh = disc
	disc_mi.material_override = terrain_swatch_mat
	disc_mi.position = Vector3(0.0, 0.22, 2.45)
	disc_mi.rotation_degrees = Vector3(-14.0, 0.0, 0.0)
	_calibration_rig.add_child(disc_mi)

	# Neutral Moor Overcast scale & grounding calibration lineup beside spheres (Shot 6)
	var cal_wayfarer: Node3D = GlbAssetKit.build_calibrated_wayfarer()
	if cal_wayfarer != null:
		cal_wayfarer.position = Vector3(-3.2, 0.0, 0.9)
		cal_wayfarer.rotation_degrees = Vector3(0.0, 165.0, 0.0)
		_calibration_rig.add_child(cal_wayfarer)

	var cal_sheep: Node3D = GlbAssetKit.build_calibrated_sheep()
	if cal_sheep != null:
		cal_sheep.position = Vector3(3.2, 0.0, 1.2)
		cal_sheep.rotation_degrees = Vector3(0.0, -135.0, 0.0)
		_calibration_rig.add_child(cal_sheep)

	var cal_cairn: Node3D = GlbAssetKit.build_calibrated_cairn()
	if cal_cairn != null:
		cal_cairn.position = Vector3(3.5, 0.0, -0.4)
		cal_cairn.rotation_degrees = Vector3(0.0, 180.0, 0.0)
		_calibration_rig.add_child(cal_cairn)


# ---------------------------------------------------------------------------
# 9. Six Deterministic Look-Dev Cameras & True GPU/CPU Telemetry Capture Runner
# ---------------------------------------------------------------------------

func _setup_cameras_and_shots() -> void:
	_camera = Camera3D.new()
	_camera.name = "LookDevCamera"
	_camera.fov = 56.0
	_camera.near = 0.08
	_camera.far = 260.0
	_camera.current = true
	add_child(_camera)

	var h_ridge: float = _sample_height(-10.5, 16.5)
	var h_croft: float = _sample_height(-8.0, -4.0)
	var h_cal: float = _sample_height(-30.0, 26.0)
	var h_grove: float = _sample_height(-12.8, 7.6)

	_shots = [
		# 01: 3-Band Moor Vista & Fog Curtain (ridge heather foreground -> sheep trail -> warm croft -> misty cirque crags & starry tarn)
		ShotSpec.new("01_moor_vista_fog_curtain.png", Vector3(-10.5, h_ridge + 2.35, 16.5), Vector3(4.5, 2.2, -5.5), 58.0, false),
		# 02: Two-Tier Basalt Promontory & Dynamic Wetness Rim (+1.65m dry dappled-lichen Upper Shelf + +0.65m slick wet Lower Rim + open starry tarn)
		ShotSpec.new("02_basalt_promontory_wetness.png", Vector3(14.8, 2.35, 3.9), Vector3(9.6, 0.82, -0.7), 46.0, false),
		# 03: Deterministic Star-Tarn Swatch (glamour_intensity=1.0 ink-black winter stars vs 0.0 basalt-ringed honest overcast pool under grey sky)
		ShotSpec.new("03_star_tarn_glamour_swatch.png", Vector3(16.0, 3.85, 10.6), Vector3(20.6, 0.95, -2.5), 54.0, false),
		# 04: Caledonian Woodland & Bent-Normal Foliage Exhibit (copper-barked Scots pines >= 2.8m trunks + full layered canopy + backlit heather/ferns)
		ShotSpec.new("04_caledonian_woodland_foliage.png", Vector3(-12.8, h_grove + 1.55, 7.6), Vector3(-17.8, h_grove + 4.3, -8.5), 58.0, false),
		# 05: Grounded Old Mairi's Croft Hearth Sanctuary (warm 2500K AreaLight3D + Old Mairi + split iron pot/bellows/dishes)
		ShotSpec.new("05_hearth_amber_sanctuary.png", Vector3(-5.8, h_croft + 1.55, 2.15), Vector3(-8.4, h_croft + 0.85, -1.65), 48.0, false),
		# 06: Neutral 4-Sphere AgX Calibration + Wayfarer / Highland Sheep / Carved Cairn Scale & Grounding Lineup
		ShotSpec.new("06_calibration_spheres_swatches.png", Vector3(-30.0, h_cal + 1.95, 33.4), Vector3(-30.0, h_cal + 0.95, 26.4), 48.0, true),
	]


func _apply_shot(idx: int) -> void:
	_active_shot_idx = clampi(idx, 0, _shots.size() - 1)
	var shot: ShotSpec = _shots[_active_shot_idx]
	_calibration_rig.visible = shot.show_cal
	_camera.fov = shot.fov
	_camera.global_position = shot.pos
	_camera.look_at(shot.target, Vector3.UP)


func _run_capture_sequence() -> void:
	OS.low_processor_usage_mode = false
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	DisplayServer.window_set_flag(DisplayServer.WINDOW_FLAG_ALWAYS_ON_TOP, true)
	DisplayServer.window_move_to_foreground()
	Engine.max_fps = 0

	var vp_rid: RID = get_viewport().get_viewport_rid()
	RenderingServer.viewport_set_measure_render_time(vp_rid, true)

	var _mk_err: Error = DirAccess.make_dir_recursive_absolute(_out_dir)

	_apply_shot(0)
	for _w: int in range(32):
		await get_tree().process_frame

	var render_times_ms: Array[float] = []
	var wall_times_ms: Array[float] = []
	var captured_files: Array[String] = []

	for idx: int in range(_shots.size()):
		_apply_shot(idx)
		var last_usec: int = Time.get_ticks_usec()
		for f: int in range(20):
			await get_tree().process_frame
			var now_usec: int = Time.get_ticks_usec()
			if f >= 8:
				var gpu_ms: float = RenderingServer.viewport_get_measured_render_time_gpu(vp_rid)
				var cpu_ms: float = RenderingServer.viewport_get_measured_render_time_cpu(vp_rid)
				var combined_ms: float = maxf(gpu_ms, cpu_ms)
				if combined_ms > 0.01:
					render_times_ms.append(combined_ms)
				wall_times_ms.append(float(now_usec - last_usec) / 1000.0)
			last_usec = now_usec

		RenderingServer.force_draw(false)
		await RenderingServer.frame_post_draw
		var img: Image = get_viewport().get_texture().get_image()
		var fname: String = _shots[idx].file
		var full_path: String = _out_dir.path_join(fname)
		var save_err: Error = img.save_png(full_path)
		if save_err != OK:
			push_error("LookDevGym: Failed saving %s (err=%d)" % [full_path, int(save_err)])
		else:
			captured_files.append(fname)

	var primary_samples: Array[float] = render_times_ms if not render_times_ms.is_empty() else wall_times_ms
	primary_samples.sort()
	var avg_ms: float = 0.0
	for ft: float in primary_samples:
		avg_ms += ft
	if not primary_samples.is_empty():
		avg_ms /= float(primary_samples.size())
	var p95_idx: int = clampi(int(floorf(float(primary_samples.size()) * 0.95)), 0, maxi(0, primary_samples.size() - 1))
	var p95_ms: float = primary_samples[p95_idx] if not primary_samples.is_empty() else 0.0

	wall_times_ms.sort()
	var wall_p95_idx: int = clampi(int(floorf(float(wall_times_ms.size()) * 0.95)), 0, maxi(0, wall_times_ms.size() - 1))
	var wall_p95_ms: float = wall_times_ms[wall_p95_idx] if not wall_times_ms.is_empty() else 0.0

	var vp_size: Vector2i = Vector2i(get_viewport().get_visible_rect().size)
	var telemetry: Dictionary = {
		"scene": "scenes/lookdev_gym/lookdev_gym.tscn",
		"resolution": "%dx%d" % [vp_size.x, vp_size.y],
		"shots_captured": captured_files,
		"samples": primary_samples.size(),
		"avg_frame_time_ms": snappedf(avg_ms, 0.01),
		"p95_frame_time_ms": snappedf(p95_ms, 0.01),
		"wall_p95_frame_time_ms": snappedf(wall_p95_ms, 0.01),
		"metric": "max(gpu_render_ms, cpu_render_ms)" if not render_times_ms.is_empty() else "wall_ms",
		"budget_ms": 16.7,
		"within_budget": p95_ms <= 16.7,
		"renderer": RenderingServer.get_current_rendering_method(),
	}

	var f_out := FileAccess.open(_out_dir.path_join("telemetry.json"), FileAccess.WRITE)
	if f_out != null:
		f_out.store_string(JSON.stringify(telemetry, "\t"))
		f_out.close()

	print("LookDevGym capture complete: avg=%.2f ms, p95=%.2f ms (wall_p95=%.2f ms), shots=%d" % [avg_ms, p95_ms, wall_p95_ms, captured_files.size()])
	get_tree().quit(0)
