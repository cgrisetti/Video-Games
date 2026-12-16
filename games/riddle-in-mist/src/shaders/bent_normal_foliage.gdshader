shader_type spatial;
render_mode cull_disabled, depth_draw_opaque, diffuse_lambert_wrap, specular_schlick_ggx;

// M2.0b Bent-Normal Wind-Reactive Foliage Shader (ADR-002 + shader_patterns.md).
// Uses diffuse_lambert_wrap + upward-blended normals + warm/cool subsurface backlighting
// to eliminate pitch-black foliage backfaces, grounds bases via root AO, and drives WNW->ESE sway.

uniform sampler2D albedo_tex : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D normal_tex : hint_normal, filter_linear_mipmap_anisotropic;
uniform vec4 tint_base : source_color = vec4(0.56, 0.60, 0.52, 1.0);
uniform vec4 tint_tip : source_color = vec4(0.96, 0.95, 0.90, 1.0);
uniform vec3 subsurface_tint : source_color = vec3(0.76, 0.84, 0.68);
uniform float alpha_hash_scale : hint_range(0.1, 2.0) = 1.0;
uniform float roughness_val : hint_range(0.35, 1.0) = 0.86;
uniform float normal_up_blend : hint_range(0.0, 1.0) = 0.66;
uniform float root_ao_strength : hint_range(0.0, 0.85) = 0.42;
uniform float backlight_strength : hint_range(0.0, 1.0) = 0.52;
uniform float sky_bounce_lift : hint_range(0.0, 0.18) = 0.042;
uniform float normal_depth : hint_range(0.0, 1.5) = 0.55;
uniform bool invert_uv_height = false;

// Prevailing North Atlantic WNW -> ESE wind
uniform vec2 wind_dir = vec2(0.85, 0.52);
uniform float wind_speed = 1.42;
uniform float wind_strength = 0.14;
uniform float gust_scale = 0.12;

global uniform vec3 player_world_pos;
uniform float trample_radius = 0.85;
uniform float trample_strength = 0.42;

varying float v_height_mask;
varying vec4 v_vcolor;

void vertex() {
	float height_mask = invert_uv_height ? clamp(UV.y, 0.0, 1.0) : clamp(1.0 - UV.y, 0.0, 1.0);
	v_height_mask = height_mask;
	v_vcolor = COLOR;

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

	// Blend vertex normal smoothly toward world UP so cards/tufts never turn pitch-black on backfaces
	vec3 local_up = normalize((inverse(MODEL_MATRIX) * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
	NORMAL = normalize(mix(NORMAL, local_up, normal_up_blend));
}

void fragment() {
	vec4 tex = texture(albedo_tex, UV);
	ALPHA = tex.a;
	ALPHA_HASH_SCALE = alpha_hash_scale;

	vec3 grad = mix(tint_base.rgb, tint_tip.rgb, smoothstep(0.06, 0.88, v_height_mask));
	float root_ao = mix(1.0 - root_ao_strength, 1.0, smoothstep(0.0, 0.44, v_height_mask));
	float vcol_ao = mix(1.0, v_vcolor.r, 0.45);

	ALBEDO = tex.rgb * grad * root_ao * vcol_ao;
	NORMAL_MAP = texture(normal_tex, UV).rgb;
	NORMAL_MAP_DEPTH = normal_depth;
	ROUGHNESS = roughness_val;
	SPECULAR = 0.18;
	BACKLIGHT = ALBEDO * subsurface_tint * backlight_strength;
	EMISSION = ALBEDO * vec3(0.78, 0.88, 0.96) * sky_bounce_lift * smoothstep(0.05, 0.85, v_height_mask);
}
