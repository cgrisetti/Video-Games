shader_type spatial;
render_mode depth_draw_opaque, diffuse_burley, specular_schlick_ggx;

// M2.2a Height-Blended Triplanar Basalt, Top-Slope Moss/Pale-Lichen, Dynamic Surge Wetness,
// Wet Basalt Oil-Sheen Glint & Coherent Cloud-Rift Dapple (ADR-002 + ADR-007 + M2_ART_BIBLE §2.4).
// Maintains >= +20-25% dry basalt / pale-lichen luminance over surrounding peat, and darkens
// dynamically (-50% luminance, slick low roughness + cool slate-indigo glint) near surge_water_height.

uniform sampler2D rock_albedo_height : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D rock_normal_rough : hint_normal, filter_linear_mipmap_anisotropic;
uniform sampler2D moss_albedo_height : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D moss_normal_rough : hint_normal, filter_linear_mipmap_anisotropic;

uniform float uv_scale = 0.36;
uniform float rock_brightness : hint_range(0.3, 1.8) = 1.08;
uniform vec3 rock_tint : source_color = vec3(0.84, 0.88, 0.92);
uniform float moss_threshold : hint_range(0.0, 1.0) = 0.60;
uniform float moss_contrast : hint_range(0.02, 0.5) = 0.14;
uniform float moss_strength : hint_range(0.0, 1.0) = 0.64;
uniform float lichen_threshold : hint_range(0.0, 1.0) = 0.76;
uniform vec3 lichen_color : source_color = vec3(0.64, 0.68, 0.58);
uniform float lichen_strength : hint_range(0.0, 1.0) = 0.44;
uniform float wet_band_height = 0.34;
uniform float local_water_override = -999.0;
uniform vec3 wet_sheen_color : source_color = vec3(0.18, 0.24, 0.36);
uniform float wet_sheen_strength : hint_range(0.0, 0.6) = 0.26;
uniform float cloud_dapple_strength : hint_range(0.0, 0.35) = 0.12;

global uniform float surge_water_height;
global uniform vec2 cloud_drift_offset;

varying vec3 v_world_pos;
varying vec3 v_world_normal;

vec4 sample_triplanar(sampler2D tex, vec3 wpos, vec3 weights) {
	vec4 x_proj = texture(tex, wpos.zy * uv_scale);
	vec4 y_proj = texture(tex, wpos.xz * uv_scale);
	vec4 z_proj = texture(tex, wpos.xy * uv_scale);
	return x_proj * weights.x + y_proj * weights.y + z_proj * weights.z;
}

float hash_2d(vec2 p) {
	return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float value_noise_2d(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	float a = hash_2d(i);
	float b = hash_2d(i + vec2(1.0, 0.0));
	float c = hash_2d(i + vec2(0.0, 1.0));
	float d = hash_2d(i + vec2(1.0, 1.0));
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void vertex() {
	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_world_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

void fragment() {
	vec3 w = pow(abs(v_world_normal), vec3(4.0));
	w /= max(w.x + w.y + w.z, 0.0001);

	vec4 rock_ah = sample_triplanar(rock_albedo_height, v_world_pos, w);
	vec4 rock_nr = sample_triplanar(rock_normal_rough, v_world_pos, w);
	vec4 moss_ah = sample_triplanar(moss_albedo_height, v_world_pos, w);
	vec4 moss_nr = sample_triplanar(moss_normal_rough, v_world_pos, w);

	float water_y = local_water_override > -500.0 ? local_water_override : surge_water_height;
	// Subtle capillary noise along the wet tide line so it reads organically rather than as a laser line
	float tide_jitter = (value_noise_2d(v_world_pos.xz * 2.2) - 0.5) * 0.08;
	float wet_mask = 1.0 - smoothstep(water_y - 0.04, water_y + wet_band_height + tide_jitter, v_world_pos.y);

	// Height-blended upward-facing moss/turf accumulation (crevice sharp, zero alpha mush)
	float up_factor = clamp(v_world_normal.y, 0.0, 1.0);
	float height_bias = (moss_ah.a - rock_ah.a) * 0.36;
	float moss_mask = smoothstep(
		moss_threshold - moss_contrast,
		moss_threshold + moss_contrast,
		up_factor + height_bias
	) * (1.0 - wet_mask * 0.92);

	// Smooth organic pale crustose sea-lichen colonies on dry upper ledges (+20-25% Mantle cue, never snow-capped)
	float l_macro = value_noise_2d(v_world_pos.xz * 1.85 + vec2(4.2, -1.7));
	float l_micro = value_noise_2d(v_world_pos.xz * 7.4 - vec2(2.1, 7.3));
	float lichen_patch = smoothstep(0.50, 0.80, l_macro * 0.62 + l_micro * 0.38 + (rock_ah.a - 0.50) * 0.30);
	float lichen_mask = smoothstep(lichen_threshold, 0.96, up_factor + (rock_ah.a - 0.5) * 0.20)
		* lichen_patch
		* (1.0 - wet_mask);

	vec3 base_rock = rock_ah.rgb * rock_tint * rock_brightness;
	vec3 dry_albedo = mix(base_rock, moss_ah.rgb * vec3(0.72, 0.82, 0.68), moss_mask * moss_strength);
	dry_albedo = mix(dry_albedo, lichen_color * (0.86 + rock_ah.a * 0.28), lichen_mask * lichen_strength);

	float dry_rough = mix(clamp(rock_nr.a, 0.66, 0.96), clamp(moss_nr.a, 0.82, 0.96), moss_mask * moss_strength);
	dry_rough = mix(dry_rough, 0.88, lichen_mask * lichen_strength);

	// Coherent drifting cloud-rift light-break dapple sweeping across moor basalt
	vec2 cloud_p = (v_world_pos.xz + cloud_drift_offset) * 0.032;
	float c1 = sin(cloud_p.x + cos(cloud_p.y * 0.82) * 1.35);
	float c2 = cos(cloud_p.y * 1.38 - sin(cloud_p.x * 1.15) * 1.10);
	float cloud_break = smoothstep(-0.65, 0.85, c1 * 0.58 + c2 * 0.42);
	float dapple_mult = mix(1.0 - cloud_dapple_strength * 0.55, 1.0 + cloud_dapple_strength * 0.45, cloud_break);

	// Subtle wet basalt oil-sheen (cool slate-indigo grazing Fresnel glint near surge waterlines)
	vec3 view_world = normalize(CAMERA_POSITION_WORLD - v_world_pos);
	float ndotv = clamp(dot(normalize(v_world_normal), view_world), 0.0, 1.0);
	float wet_fresnel = pow(1.0 - ndotv, 3.2);
	float sheen_band = wet_mask * smoothstep(water_y - 0.95, water_y + wet_band_height * 0.9, v_world_pos.y);
	float mineral_var = 0.5 + 0.5 * sin(v_world_pos.x * 3.8 + v_world_pos.z * 3.1 + rock_ah.a * 5.0);
	vec3 oil_tint = mix(wet_sheen_color, vec3(0.14, 0.25, 0.29), mineral_var * 0.35);
	float sheen_factor = wet_fresnel * sheen_band * wet_sheen_strength;

	// Wet basalt darkens ~55% and turns slick low-roughness stone with subtle slate-indigo glint
	vec3 wet_albedo = base_rock * 0.40 + oil_tint * sheen_factor * 0.42;
	ALBEDO = mix(dry_albedo, wet_albedo, wet_mask) * dapple_mult;
	EMISSION = oil_tint * sheen_factor * 0.20 * dapple_mult;
	ROUGHNESS = mix(dry_rough, mix(0.15, 0.09, wet_fresnel * 0.65), wet_mask);
	SPECULAR = mix(0.28, 0.84, wet_mask);
	NORMAL_MAP = mix(rock_nr.rgb, moss_nr.rgb, moss_mask * 0.50);
	NORMAL_MAP_DEPTH = mix(0.95, 0.55, wet_mask);
}
