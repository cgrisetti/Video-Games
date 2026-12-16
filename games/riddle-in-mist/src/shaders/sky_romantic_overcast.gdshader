shader_type sky;

// Split-ambient North Atlantic overcast sky shader (ADR-002, M2_ART_BIBLE §2.4).
// Produces distinct cool slate zenith, misty silver horizon, and deepened peat-indigo
// ground/horizon bounce inside AT_CUBEMAP_PASS so outdoor shadows stay atmospheric without SDFGI.

uniform vec3 zenith_color : source_color = vec3(0.24, 0.31, 0.38);
uniform vec3 horizon_color : source_color = vec3(0.55, 0.62, 0.67);
uniform vec3 ground_bounce_color : source_color = vec3(0.10, 0.12, 0.15);
uniform vec3 peat_indigo_fill : source_color = vec3(0.08, 0.10, 0.17);
uniform float peat_indigo_strength : hint_range(0.0, 1.0) = 0.42;
uniform vec3 cloud_highlight : source_color = vec3(0.76, 0.81, 0.85);
uniform vec3 cloud_shadow : source_color = vec3(0.22, 0.28, 0.34);
uniform vec3 sun_glow_color : source_color = vec3(0.84, 0.87, 0.90);
uniform sampler2D cloud_noise : repeat_enable, filter_linear_mipmap;
uniform vec2 wind_drift = vec2(0.006, 0.0035);
uniform float cloud_coverage : hint_range(0.2, 0.95) = 0.72;
uniform float ambient_boost : hint_range(0.5, 2.0) = 1.05;

void sky() {
	vec3 dir = normalize(EYEDIR);
	float h = dir.y;

	vec3 sky_grad = mix(horizon_color, zenith_color, pow(clamp(h, 0.0, 1.0), 0.52));
	vec3 indigo_ground = mix(ground_bounce_color, peat_indigo_fill, peat_indigo_strength);
	vec3 horizon_bounce = mix(horizon_color * 0.48, peat_indigo_fill * 1.45, peat_indigo_strength * 0.52);
	vec3 ground_grad = mix(horizon_bounce, indigo_ground, pow(clamp(-h, 0.0, 1.0), 0.34));
	vec3 col = h >= 0.0 ? sky_grad : ground_grad;

	// Subtle veiled North Atlantic break around primary directional light
	if (LIGHT0_ENABLED && h > -0.05) {
		float sun_dot = max(dot(dir, normalize(LIGHT0_DIRECTION)), 0.0);
		float veil = pow(sun_dot, 10.0) * 0.26 + pow(sun_dot, 42.0) * 0.18;
		col += sun_glow_color * veil * smoothstep(-0.05, 0.18, h);
	}

	// Layered drifting Atlantic stratus deck with subtle peat-indigo shadow cohesion
	if (h > 0.005) {
		vec2 uv = dir.xz / (h + 0.20) * 0.28;
		float n1 = texture(cloud_noise, uv + TIME * wind_drift).r;
		float n2 = texture(cloud_noise, uv * 2.15 - TIME * wind_drift * 0.62).r;
		float n3 = texture(cloud_noise, uv * 4.30 + TIME * wind_drift * 0.35).r;
		float cloud_density = n1 * 0.56 + n2 * 0.30 + n3 * 0.14;
		float cloud_mask = smoothstep(1.0 - cloud_coverage, 0.96, cloud_density);
		float lit_edge = smoothstep(0.32, 0.78, n2 * 0.7 + n3 * 0.3);
		vec3 deep_cloud_shadow = mix(cloud_shadow, peat_indigo_fill * 2.15, peat_indigo_strength * 0.28);
		vec3 cloud_col = mix(deep_cloud_shadow, cloud_highlight, lit_edge);
		float horizon_fade = smoothstep(0.005, 0.20, h);
		col = mix(col, cloud_col, cloud_mask * 0.74 * horizon_fade);
	}

	if (AT_CUBEMAP_PASS) {
		// Deepen lower-hemisphere split-ambient bounce with cool peat-indigo shadow fill
		float lower_band = 1.0 - smoothstep(-0.06, 0.22, h);
		vec3 ambient_col = mix(col, mix(col, peat_indigo_fill * 1.35, 0.32), lower_band * peat_indigo_strength);
		COLOR = ambient_col * ambient_boost;
	} else {
		COLOR = col;
	}
}
