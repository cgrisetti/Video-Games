shader_type spatial;
render_mode cull_back;

// Opaque 4x4 Bayer screen-space dither fade for player mesh when camera arm < 0.65m (ADR-008, TECH_DESIGN.md §3.2).
// Supports both solid greybox fallback and PBR-textured Meshy .glb characters (M2.2b).
uniform vec4 albedo_color : source_color = vec4(1.0, 1.0, 1.0, 1.0);
uniform float roughness_val : hint_range(0.0, 1.0) = 0.85;
uniform float roughness_floor : hint_range(0.0, 1.0) = 0.72;
uniform float metallic_scale : hint_range(0.0, 1.0) = 0.12;
uniform float dither_alpha : hint_range(0.0, 1.0) = 1.0;

uniform bool use_pbr_textures = false;
uniform sampler2D albedo_tex : source_color, filter_linear_mipmap, repeat_enable;
uniform sampler2D normal_tex : hint_normal, filter_linear_mipmap, repeat_enable;
uniform sampler2D orm_tex : hint_default_white, filter_linear_mipmap, repeat_enable;
uniform float normal_depth : hint_range(0.0, 2.0) = 1.0;

const mat4 BAYER_4X4 = mat4(
	vec4(0.0 / 16.0,  8.0 / 16.0,  2.0 / 16.0, 10.0 / 16.0),
	vec4(12.0 / 16.0, 4.0 / 16.0, 14.0 / 16.0,  6.0 / 16.0),
	vec4(3.0 / 16.0, 11.0 / 16.0,  1.0 / 16.0,  9.0 / 16.0),
	vec4(15.0 / 16.0, 7.0 / 16.0, 13.0 / 16.0,  5.0 / 16.0)
);

void fragment() {
	if (dither_alpha <= 0.001) {
		discard;
	}
	if (dither_alpha < 0.999) {
		int px = int(FRAGCOORD.x) & 3;
		int py = int(FRAGCOORD.y) & 3;
		float threshold = BAYER_4X4[py][px];
		if (dither_alpha <= threshold) {
			discard;
		}
	}
	if (use_pbr_textures) {
		vec3 base_rgb = texture(albedo_tex, UV).rgb * albedo_color.rgb;
		vec3 orm = texture(orm_tex, UV).rgb;
		ALBEDO = base_rgb;
		NORMAL_MAP = texture(normal_tex, UV).rgb;
		NORMAL_MAP_DEPTH = normal_depth;
		ROUGHNESS = clamp(orm.g * roughness_val, roughness_floor, 1.0);
		METALLIC = orm.b * metallic_scale;
		AO = mix(1.0, orm.r, 0.45);
	} else {
		ALBEDO = albedo_color.rgb;
		ROUGHNESS = roughness_val;
	}
}
