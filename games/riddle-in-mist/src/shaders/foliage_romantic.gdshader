shader_type spatial;
render_mode cull_disabled, depth_draw_opaque, diffuse_lambert_wrap, specular_schlick_ggx;

// Bent-normal wind-reactive foliage shader (ADR-002, ADR-016, M2_ART_BIBLE §2.4).
// Eliminates dark shadow crush & pitch-black backfaces via diffuse_lambert_wrap, strong
// upward normal blending, subtle sky-bounce ambient fill, WNW -> ESE wind waves,
// smooth per-instance camera distance scale-sink + TAA ALPHA_HASH dissolve,
// drifting cloud-rift light-break dapple, and optional muted plum heather tip accents.

uniform sampler2D albedo_tex : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D normal_tex : hint_normal, filter_linear_mipmap_anisotropic;
uniform vec4 tint_base : source_color = vec4(0.84, 0.88, 0.78, 1.0);
uniform vec4 tint_tip : source_color = vec4(1.24, 1.22, 1.14, 1.0);
uniform vec3 tip_accent_color : source_color = vec3(0.47, 0.33, 0.43);
uniform float tip_accent_strength : hint_range(0.0, 0.6) = 0.0;
uniform float alpha_hash_scale : hint_range(0.1, 2.0) = 1.0;
uniform float roughness_val : hint_range(0.2, 1.0) = 0.86;
uniform float normal_up_blend : hint_range(0.0, 1.0) = 0.78;
uniform float root_ao_strength : hint_range(0.0, 0.85) = 0.34;
uniform float backlight_strength : hint_range(0.0, 1.2) = 0.58;
uniform float sky_bounce_lift : hint_range(0.0, 0.25) = 0.045;
uniform float normal_depth : hint_range(0.0, 1.5) = 0.50;
uniform bool invert_uv_height = false;

// Smooth pop-free distance dissolve + vertical turf sink (ADR-016)
uniform float fade_start_dist = 42.0;
uniform float fade_end_dist = 68.0;
uniform float fade_sink_min : hint_range(0.1, 1.0) = 0.28;

// Prevailing WNW -> ESE wind
uniform vec2 wind_dir = vec2(0.85, 0.52);
uniform float wind_speed = 1.35;
uniform float wind_strength = 0.14;
uniform float gust_scale = 0.12;

global uniform vec3 player_world_pos;
global uniform vec2 cloud_drift_offset;
uniform float trample_radius = 0.85;
uniform float trample_strength = 0.42;
uniform float cloud_dapple_strength : hint_range(0.0, 0.35) = 0.14;

varying float v_height_mask;
varying vec4 v_vcolor;
varying float v_dist_fade;
varying vec3 v_world_pos;

void vertex() {
	float height_mask = invert_uv_height ? clamp(UV.y, 0.0, 1.0) : clamp(1.0 - UV.y, 0.0, 1.0);
	v_height_mask = height_mask;
	v_vcolor = COLOR;

	// Per-instance camera distance dissolve & gentle sink into moor turf before chunk AABB cull
	vec3 inst_origin = MODEL_MATRIX[3].xyz;
	float cam_dist = length(CAMERA_POSITION_WORLD - inst_origin);
	float dist_fade = (fade_end_dist > fade_start_dist)
		? (1.0 - smoothstep(fade_start_dist, fade_end_dist, cam_dist))
		: 1.0;
	v_dist_fade = dist_fade;
	VERTEX.y *= mix(fade_sink_min, 1.0, dist_fade);

	vec3 world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	vec2 wdir = normalize(wind_dir);

	float phase = dot(world_pos.xz, wdir) * gust_scale - TIME * wind_speed;
	float macro_gust = sin(phase) * 0.65 + sin(phase * 2.13 + 1.4) * 0.35;
	float micro_flutter = sin(TIME * 4.1 + world_pos.x * 3.1 + world_pos.z * 2.7) * 0.16;
	float sway = (macro_gust + micro_flutter) * wind_strength * height_mask * height_mask;

	vec3 world_offset = vec3(wdir.x * sway, -abs(sway) * 0.18, wdir.y * sway);

	vec2 to_blade = world_pos.xz - player_world_pos.xz;
	float dist = length(to_blade);
	if (dist < trample_radius && dist > 0.001) {
		float push = smoothstep(trample_radius, 0.0, dist) * trample_strength * height_mask;
		vec2 push_dir = to_blade / dist;
		world_offset.xz += push_dir * push;
		world_offset.y -= push * 0.32;
	}

	vec3 local_offset = (inverse(MODEL_MATRIX) * vec4(world_offset, 0.0)).xyz;
	VERTEX += local_offset;
	v_world_pos = world_pos + world_offset;

	// Blend normal strongly toward world UP so grass/heather/needles stay naturally lit from every angle
	vec3 local_up = normalize((inverse(MODEL_MATRIX) * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
	NORMAL = normalize(mix(NORMAL, local_up, normal_up_blend));
}

void fragment() {
	vec4 tex = texture(albedo_tex, UV);
	ALPHA = tex.a * v_dist_fade;
	ALPHA_HASH_SCALE = alpha_hash_scale;

	vec3 grad = mix(tint_base.rgb, tint_tip.rgb, smoothstep(0.05, 0.88, v_height_mask));
	float root_ao = mix(1.0 - root_ao_strength, 1.0, smoothstep(0.0, 0.44, v_height_mask));
	vec3 vcol_tint = mix(vec3(1.0), v_vcolor.rgb, 0.44);

	// Slow world-space drifting cloud-rift light-break dapple (~12-16% modulation)
	vec2 cloud_p = (v_world_pos.xz + cloud_drift_offset) * 0.032;
	float c1 = sin(cloud_p.x + cos(cloud_p.y * 0.82) * 1.35);
	float c2 = cos(cloud_p.y * 1.38 - sin(cloud_p.x * 1.15) * 1.10);
	float cloud_break = smoothstep(-0.65, 0.85, c1 * 0.58 + c2 * 0.42);
	float dapple_mult = mix(1.0 - cloud_dapple_strength * 0.55, 1.0 + cloud_dapple_strength * 0.45, cloud_break);

	vec3 col = tex.rgb * grad * root_ao * vcol_tint;

	// Organic clumped muted-plum heather tip accents (when enabled on heather material)
	if (tip_accent_strength > 0.001) {
		float bloom_patch = smoothstep(0.32, 0.82, 0.5 + 0.5 * sin(v_world_pos.x * 0.19 + sin(v_world_pos.z * 0.15) * 1.4));
		float tip_mask = smoothstep(0.56, 0.96, v_height_mask) * bloom_patch * tip_accent_strength;
		col = mix(col, tip_accent_color * (0.92 + 0.16 * cloud_break), tip_mask);
	}

	col *= dapple_mult;
	ALBEDO = col;
	EMISSION = col * sky_bounce_lift * smoothstep(0.15, 0.9, v_height_mask);
	NORMAL_MAP = texture(normal_tex, UV).rgb;
	NORMAL_MAP_DEPTH = normal_depth;
	ROUGHNESS = roughness_val;
	SPECULAR = 0.18;
	BACKLIGHT = col * backlight_strength;
}
