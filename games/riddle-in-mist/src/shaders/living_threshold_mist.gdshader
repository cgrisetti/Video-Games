shader_type fog;

// M2.2a Living Threshold Mist (M2_ART_BIBLE §2.4).
// Lightweight procedural volumetric fog shader for curling low ground-mist ribbons across
// Loch Mór's Star-Tarn basin and sheltered SW Caledonian Pine Grove. Reacts subtly (~18%
// thinning & gentle skirt lift) to global uniform mist_calm_factor during Listening Gaze
// dwell or motif resonance without requiring extra texture samples.

uniform float base_density : hint_range(0.0, 0.5) = 0.036;
uniform vec3 mist_albedo : source_color = vec3(0.58, 0.66, 0.72);
uniform vec3 mist_shadow_tint : source_color = vec3(0.36, 0.44, 0.53);
uniform vec3 mist_emission : source_color = vec3(0.010, 0.015, 0.022);
uniform float edge_fade : hint_range(0.05, 0.9) = 0.45;
uniform float scroll_speed : hint_range(0.0, 1.0) = 0.14;
uniform float ribbon_scale : hint_range(0.01, 0.5) = 0.065;
uniform float ribbon_contrast : hint_range(0.0, 1.0) = 0.58;
uniform float calm_thin_amount : hint_range(0.0, 0.5) = 0.18;
uniform float calm_lift_amount : hint_range(0.0, 0.35) = 0.14;
uniform vec2 wind_dir = vec2(0.85, 0.52);

global uniform float mist_calm_factor;

void fog() {
	float calm = clamp(mist_calm_factor, 0.0, 1.0);

	// Soft elliptical horizontal falloff inside FogVolume bounds (zero hard box corners)
	float radial_xz = length((UVW.xz - vec2(0.5)) * 2.0);
	float horiz_fade = 1.0 - smoothstep(1.0 - edge_fade, 1.0, radial_xz);

	// Ground-hugging vertical veil that gently lifts its lower skirt (~14%) and thins (~18%) when calm
	float skirt_start = calm * calm_lift_amount;
	float bottom_fade = smoothstep(skirt_start, skirt_start + 0.18, UVW.y);
	float top_fade = 1.0 - smoothstep(0.34, 0.96, UVW.y);
	float vert_mask = bottom_fade * top_fade;

	// Curling WNW -> ESE drifting ground-mist ribbons (cheap dual-octave domain warp)
	vec2 wdir = normalize(wind_dir);
	vec2 p = WORLD_POSITION.xz * ribbon_scale - wdir * (TIME * scroll_speed);
	float warp_x = sin(p.y * 1.65 + TIME * 0.19) * 0.65 + cos(p.x * 0.92 - TIME * 0.13) * 0.35;
	float warp_y = cos(p.x * 1.48 - TIME * 0.17) * 0.65 + sin(p.y * 1.08 + TIME * 0.11) * 0.35;
	vec2 curled = p + vec2(warp_x, warp_y) * 0.72;

	float wisp_a = 0.5 + 0.5 * sin(curled.x * 2.1 + cos(curled.y * 1.85 + WORLD_POSITION.y * 0.55));
	float wisp_b = 0.5 + 0.5 * cos(curled.y * 2.65 - sin(curled.x * 2.25 - TIME * 0.21));
	float wisp = clamp(wisp_a * 0.62 + wisp_b * 0.38, 0.0, 1.0);
	float ribbon = mix(1.0, wisp, ribbon_contrast);

	float thin_mult = mix(1.0, 1.0 - calm_thin_amount, calm);
	float mask = horiz_fade * vert_mask;

	DENSITY = base_density * mask * ribbon * thin_mult;
	ALBEDO = mix(mist_shadow_tint, mist_albedo, clamp(wisp_a * 0.65 + UVW.y * 0.35, 0.0, 1.0));
	EMISSION = mist_emission * mask * (0.60 + 0.40 * wisp_a) * thin_mult;
}
