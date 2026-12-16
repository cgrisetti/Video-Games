shader_type spatial;
render_mode depth_draw_opaque, diffuse_burley, specular_schlick_ggx;

// Height-blended triplanar Scottish basalt, organic dappled crustose sea-lichen Mantle cue,
// and dynamic surge wetness darkening (ADR-002 + ADR-007 + M2_ART_BIBLE.md — Pass 2).

uniform sampler2D rock_albedo_height : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D rock_normal_rough : hint_normal, filter_linear_mipmap_anisotropic;
uniform sampler2D moss_albedo_height : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D moss_normal_rough : hint_normal, filter_linear_mipmap_anisotropic;

uniform float uv_scale = 0.42;
uniform float rock_brightness : hint_range(0.25, 1.8) = 0.56;
uniform vec3 rock_tint : source_color = vec3(0.76, 0.82, 0.88);
uniform float moss_threshold : hint_range(0.0, 1.0) = 0.58;
uniform float moss_contrast : hint_range(0.02, 0.5) = 0.16;
uniform float moss_strength : hint_range(0.0, 1.0) = 0.72;
uniform float lichen_threshold : hint_range(0.0, 1.0) = 0.72;
uniform vec3 lichen_color : source_color = vec3(0.54, 0.59, 0.51);
uniform float lichen_strength : hint_range(0.0, 1.0) = 0.42;
uniform float wet_band_height = 0.48;
uniform float local_water_override = -999.0;

global uniform float surge_water_height;

varying vec3 v_world_pos;
varying vec3 v_world_normal;

vec4 sample_triplanar(sampler2D tex, vec3 wpos, vec3 weights) {
	vec4 x_proj = texture(tex, wpos.zy * uv_scale);
	vec4 y_proj = texture(tex, wpos.xz * uv_scale);
	vec4 z_proj = texture(tex, wpos.xy * uv_scale);
	return x_proj * weights.x + y_proj * weights.y + z_proj * weights.z;
}

float organic_patch_noise(vec3 p) {
	float n1 = sin(p.x * 1.9 + sin(p.z * 1.4)) * cos(p.z * 1.7 + cos(p.x * 1.2));
	float n2 = sin(p.x * 4.7 - p.z * 3.9 + p.y * 2.1) * 0.5;
	float n3 = cos(p.x * 9.3 + p.z * 8.1) * 0.25;
	return clamp(0.5 + 0.34 * n1 + 0.22 * n2 + 0.14 * n3, 0.0, 1.0);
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
	float wet_mask = 1.0 - smoothstep(water_y - 0.08, water_y + wet_band_height, v_world_pos.y);

	// Organic mottled moss on damp upward surfaces (blended via rock height crevices)
	float up_factor = clamp(v_world_normal.y, 0.0, 1.0);
	float patch = organic_patch_noise(v_world_pos);
	float height_bias = (moss_ah.a - rock_ah.a) * 0.36;
	float moss_mask = smoothstep(
		moss_threshold - moss_contrast,
		moss_threshold + moss_contrast,
		up_factor + height_bias + (patch - 0.5) * 0.28
	) * (1.0 - wet_mask * 0.88);

	// Crustose pale sage sea-lichen grows in dappled organic colonies along high dry rims (never a solid snow cap!)
	float lichen_colony = smoothstep(0.46, 0.78, patch * 0.65 + rock_ah.a * 0.45);
	float lichen_mask = smoothstep(lichen_threshold, 0.94, up_factor + (rock_ah.a - 0.5) * 0.20)
		* lichen_colony
		* (1.0 - wet_mask);

	// Subtle macro stone weathering variation so masonry/slabs never look uniformly lit
	float macro_var = 0.86 + 0.28 * organic_patch_noise(v_world_pos * 0.45);
	vec3 base_rock = rock_ah.rgb * rock_tint * rock_brightness * macro_var;
	vec3 dry_albedo = mix(base_rock, moss_ah.rgb * vec3(0.62, 0.70, 0.56), moss_mask * moss_strength);
	dry_albedo = mix(dry_albedo, lichen_color * (0.85 + 0.30 * rock_ah.a), lichen_mask * lichen_strength);

	float dry_rough = mix(clamp(rock_nr.a, 0.62, 0.96), clamp(moss_nr.a, 0.80, 0.96), moss_mask * moss_strength);
	dry_rough = mix(dry_rough, 0.90, lichen_mask * lichen_strength);

	// Submerged/splashed basalt darkens ~55% and becomes slick low-roughness wet stone
	ALBEDO = mix(dry_albedo, base_rock * 0.36, wet_mask);
	ROUGHNESS = mix(dry_rough, 0.14, wet_mask);
	SPECULAR = mix(0.30, 0.78, wet_mask);
	NORMAL_MAP = mix(rock_nr.rgb, moss_nr.rgb, moss_mask * 0.55);
	NORMAL_MAP_DEPTH = mix(1.05, 0.55, wet_mask);
}
