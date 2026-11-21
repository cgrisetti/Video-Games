// Shackled Beast harness material: dark forged iron, quarried slate, or crucible
// bronze veined with pulsing Deep-Ink in the Four-Sign palette.
shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back, diffuse_burley, specular_schlick_ggx;

uniform vec4 shackle_sign_color : source_color = vec4(0.851, 0.510, 0.169, 1.0);
uniform vec4 base_metal_color : source_color = vec4(0.16, 0.15, 0.17, 1.0);
uniform float metallic : hint_range(0.0, 1.0) = 0.85;
uniform float roughness : hint_range(0.0, 1.0) = 0.42;
uniform float emissive_strength : hint_range(0.0, 6.0) = 1.35;
uniform float pulse_speed : hint_range(0.0, 12.0) = 3.2;

void fragment() {
	float band_a = smoothstep(0.32, 0.48, abs(sin(UV.x * 18.84955 + TIME * 0.4)));
	float seam = smoothstep(0.62, 0.88, cos(UV.y * 12.56637) * 0.5 + 0.5);
	float vein_mask = clamp(band_a * seam + (1.0 - seam) * 0.28, 0.0, 1.0);
	float pulse = 0.68 + 0.32 * sin(TIME * pulse_speed + UV.x * 4.0);
	vec3 metal = base_metal_color.rgb * (0.88 + 0.12 * sin(UV.x * 40.0) * sin(UV.y * 30.0));
	ALBEDO = mix(metal, shackle_sign_color.rgb, vein_mask * 0.45);
	METALLIC = metallic * (1.0 - vein_mask * 0.35);
	ROUGHNESS = mix(roughness, 0.22, vein_mask);
	RIM = 0.45;
	RIM_TINT = 0.7;
	EMISSION = shackle_sign_color.rgb * vein_mask * emissive_strength * pulse;
}
