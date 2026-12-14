shader_type spatial;
render_mode depth_draw_opaque, diffuse_burley, specular_schlick_ggx;

// Height-blended triplanar basalt, pale sea-lichen Mantle cue, and dynamic surge wetness
// (ADR-002 + ADR-007 + M2_ART_BIBLE.md).

uniform sampler2D rock_albedo_height : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D rock_normal_rough : hint_normal, filter_linear_mipmap_anisotropic;
uniform sampler2D moss_albedo_height : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D moss_normal_rough : hint_normal, filter_linear_mipmap_anisotropic;

uniform float uv_scale = 0.38;
uniform float rock_brightness : hint_range(0.3, 1.8) = 0.88;
uniform vec3 rock_tint : source_color = vec3(0.86, 0.90, 0.95);
uniform float moss_threshold : hint_range(0.0, 1.0) = 0.62;
uniform float moss_contrast : hint_range(0.02, 0.5) = 0.14;
uniform float lichen_threshold : hint_range(0.0, 1.0) = 0.78;
uniform vec3 lichen_color : source_color = vec3(0.72, 0.76, 0.68);
uniform float lichen_strength : hint_range(0.0, 1.0) = 0.58;
uniform float wet_band_height = 0.38;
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
	float wet_mask = 1.0 - smoothstep(water_y - 0.06, water_y + wet_band_height, v_world_pos.y);

	// Height-blended upward-facing moss/turf accumulation
	float up_factor = clamp(v_world_normal.y, 0.0, 1.0);
	float height_bias = (moss_ah.a - rock_ah.a) * 0.34;
	float moss_mask = smoothstep(
		moss_threshold - moss_contrast,
		moss_threshold + moss_contrast,
		up_factor + height_bias
	) * (1.0 - wet_mask * 0.90);

	// Dry crustose pale sea-lichen along crisp dry upper ledges (+20-25% Mantle readability)
	float lichen_noise = fract(sin(dot(floor(v_world_pos.xz * 3.5), vec2(12.9898, 78.233))) * 43758.5453);
	float lichen_mask = smoothstep(lichen_threshold, 0.96, up_factor + (rock_ah.a - 0.5) * 0.25)
		* smoothstep(0.15, 0.70, rock_ah.a + lichen_noise * 0.12)
		* (1.0 - wet_mask);

	vec3 base_rock = rock_ah.rgb * rock_tint * rock_brightness;
	vec3 dry_albedo = mix(base_rock, moss_ah.rgb * 0.78, moss_mask * 0.65);
	dry_albedo = mix(dry_albedo, lichen_color, lichen_mask * lichen_strength);

	float dry_rough = mix(clamp(rock_nr.a, 0.58, 0.96), clamp(moss_nr.a, 0.78, 0.96), moss_mask * 0.65);
	dry_rough = mix(dry_rough, 0.88, lichen_mask * lichen_strength);

	// Submerged/splashed basalt darkens ~55% and becomes slick low-roughness stone
	ALBEDO = mix(dry_albedo, base_rock * 0.38, wet_mask);
	ROUGHNESS = mix(dry_rough, 0.15, wet_mask);
	SPECULAR = mix(0.32, 0.72, wet_mask);
	NORMAL_MAP = mix(rock_nr.rgb, moss_nr.rgb, moss_mask * 0.55);
	NORMAL_MAP_DEPTH = mix(0.95, 0.55, wet_mask);
}
