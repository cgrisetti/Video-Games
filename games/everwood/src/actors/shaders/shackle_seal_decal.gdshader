// Inverted Maker-Seal decal over a Shackled Beast's shackle clasp.
// Oriented upright around the UV +Y axis (so 180-degree X pitch points the
// seal downward until Flow-Link re-stamping turns it upright).
// glyph: 0 ring · 1 gear (Iron-Root) · 2 star (Rime-Gale) · 3 sun (Warm-Hearth) · 4 moon (Star-Tide)
shader_type spatial;
render_mode unshaded, blend_mix, cull_disabled, shadows_disabled;

uniform vec4 sign_color : source_color = vec4(0.16, 0.15, 0.18, 1.0);
uniform vec4 dark_ink_color : source_color = vec4(0.12, 0.11, 0.14, 1.0);
uniform int glyph = 1;
uniform float emissive_brightness : hint_range(0.0, 6.0) = 0.55;
// 0.0: inverted dark Deep-Ink pulse; 1.0: counter-Sign active burst; 2.0: upright Maker-Seal.
uniform float active_glimmer = 0.0;

float ring_line(float value, float center, float width) {
	return smoothstep(width, 0.0, abs(value - center));
}

float tri_distance(vec2 p) {
	// Point-up Maker-Seal triangle so 180-degree pitch clearly inverts it.
	const float k = 1.7320508;
	vec2 q = vec2(abs(p.x), p.y);
	q.x -= 0.68;
	q.y += 0.38;
	if (q.x + k * q.y > 0.0) {
		q = vec2(q.x - k * q.y, -k * q.x - q.y) * 0.5;
	}
	q.x -= clamp(q.x, -1.36, 0.0);
	return -length(q) * sign(q.y);
}

void fragment() {
	vec2 p = UV * 2.0 - 1.0;
	p.y = -p.y;
	float r = length(p);
	float a = atan(p.y, p.x);
	float pulse = 0.72 + 0.28 * sin(TIME * (active_glimmer > 0.5 ? 7.5 : 2.8));

	float outer_ring = ring_line(r, 0.90, 0.055) + ring_line(r, 0.74, 0.032);
	float tri = smoothstep(0.055, 0.0, abs(tri_distance(p * 1.15)));
	float emblem = 0.0;
	if (glyph == 1) {
		float teeth = step(0.5, fract((a / TAU + TIME * 0.08) * 10.0));
		emblem = ring_line(r, 0.34 + teeth * 0.07, 0.04) + ring_line(r, 0.15, 0.035);
	} else if (glyph == 2) {
		float star = 0.22 + 0.22 * pow(0.5 + 0.5 * cos(6.0 * a), 4.0);
		emblem = ring_line(r, star, 0.04) + ring_line(r, 0.11, 0.03);
	} else if (glyph == 3) {
		float rays = step(0.75, cos(12.0 * a)) * step(0.28, r) * step(r, 0.52);
		emblem = ring_line(r, 0.22, 0.04) + rays * 0.85;
	} else if (glyph == 4) {
		float disc = smoothstep(0.36, 0.32, r);
		float bite = smoothstep(0.30, 0.26, length(p - vec2(0.14, 0.05)));
		emblem = clamp(disc - bite, 0.0, 1.0);
	}

	float disc_back = smoothstep(0.96, 0.90, r) * 0.72;
	float stroke = clamp(outer_ring + tri + emblem, 0.0, 1.0);
	vec3 ink = mix(dark_ink_color.rgb, sign_color.rgb, clamp(active_glimmer, 0.0, 1.0));
	vec3 final_col = mix(vec3(0.06, 0.05, 0.07), ink * emissive_brightness * pulse, stroke);
	ALBEDO = final_col;
	ALPHA = clamp(disc_back + stroke, 0.0, 1.0) * step(r, 0.98);
}
