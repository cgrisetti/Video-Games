shader_type spatial;
render_mode depth_draw_opaque, diffuse_burley, specular_schlick_ggx;

// M2.0b Height-Blended 4-Layer Painterly Terrain Shader (fallback / standalone terrain swatch
// complementing Terrain3D v1.1 clipmaps in Loch Mór & Look-Dev Gym).
// Splat RGBA: R = Heather/Moss, G = Dry Basalt, B = Wet Peat, A = Sheep Trail / Weathered Stone.

uniform sampler2D splat_map : filter_linear_mipmap;
uniform sampler2D layer0_albedo_height : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D layer0_normal_rough : hint_normal, filter_linear_mipmap_anisotropic;
uniform sampler2D layer1_albedo_height : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D layer1_normal_rough : hint_normal, filter_linear_mipmap_anisotropic;
uniform sampler2D layer2_albedo_height : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D layer2_normal_rough : hint_normal, filter_linear_mipmap_anisotropic;
uniform sampler2D layer3_albedo_height : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D layer3_normal_rough : hint_normal, filter_linear_mipmap_anisotropic;

uniform float tile_uv_scale = 0.25;
uniform float height_blend_depth : hint_range(0.04, 0.5) = 0.18;
uniform float slope_rock_start : hint_range(0.3, 0.95) = 0.72;

varying vec3 v_world_pos;
varying vec3 v_world_normal;

void vertex() {
	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_world_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

void fragment() {
	vec2 wuv = v_world_pos.xz * tile_uv_scale;
	vec4 splat = texture(splat_map, UV);

	// Auto-expose dry basalt on steeper cliff faces (> ~32 deg)
	float cliff_w = 1.0 - smoothstep(slope_rock_start - 0.12, slope_rock_start + 0.08, clamp(v_world_normal.y, 0.0, 1.0));
	vec4 weights = splat;
	weights.g = max(weights.g, cliff_w);
	float w_sum = max(weights.r + weights.g + weights.b + weights.a, 0.0001);
	weights /= w_sum;

	vec4 ah0 = texture(layer0_albedo_height, wuv);
	vec4 nr0 = texture(layer0_normal_rough, wuv);
	vec4 ah1 = texture(layer1_albedo_height, wuv);
	vec4 nr1 = texture(layer1_normal_rough, wuv);
	vec4 ah2 = texture(layer2_albedo_height, wuv);
	vec4 nr2 = texture(layer2_normal_rough, wuv);
	vec4 ah3 = texture(layer3_albedo_height, wuv);
	vec4 nr3 = texture(layer3_normal_rough, wuv);

	// Height-weighted crevice blend (zero blurry alpha mush)
	float h0 = ah0.a + weights.r;
	float h1 = ah1.a + weights.g;
	float h2 = ah2.a + weights.b;
	float h3 = ah3.a + weights.a;
	float ma = max(max(h0, h1), max(h2, h3)) - height_blend_depth;

	float b0 = max(h0 - ma, 0.0) * weights.r;
	float b1 = max(h1 - ma, 0.0) * weights.g;
	float b2 = max(h2 - ma, 0.0) * weights.b;
	float b3 = max(h3 - ma, 0.0) * weights.a;
	float b_sum = max(b0 + b1 + b2 + b3, 0.0001);
	b0 /= b_sum;
	b1 /= b_sum;
	b2 /= b_sum;
	b3 /= b_sum;

	ALBEDO = ah0.rgb * b0 + ah1.rgb * b1 + ah2.rgb * b2 + ah3.rgb * b3;
	NORMAL_MAP = nr0.rgb * b0 + nr1.rgb * b1 + nr2.rgb * b2 + nr3.rgb * b3;
	ROUGHNESS = clamp(nr0.a * b0 + nr1.a * b1 + nr2.a * b2 + nr3.a * b3, 0.42, 0.96);
	SPECULAR = 0.28;
}
