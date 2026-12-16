shader_type spatial;
render_mode depth_draw_opaque, diffuse_burley, specular_schlick_ggx;

// M2.2a Deterministic Fresnel Star-Swallowed Tarn Water (ADR-002 + M2_ART_BIBLE §2.4).
// Strictly ZERO SSR! Blends pitch-black peat-tannin water with a deterministic multi-layer
// winter starfield & subtle Milky Way reflection via view-angle Fresnel + grazing stabilization,
// gated cleanly by glamour_intensity (1.0 = impossible winter stars under grey overcast;
// 0.0 = rippled deeper overcast slate #4F606C-#6E7F8A with wind catspaw reflections),
// plus an optional radial silver-pearl resolution ripple (resolve_ripple_radius >= 0.0)
// dissolving star-glamour outward from resolve_origin_xz on RESOLVED_GLEN.

uniform vec3 peat_water_color : source_color = vec3(0.004, 0.008, 0.016);
uniform vec3 overcast_reflect_color : source_color = vec3(0.36, 0.45, 0.51);
uniform vec3 overcast_deep_color : source_color = vec3(0.16, 0.22, 0.27);
uniform vec3 night_void_color : source_color = vec3(0.004, 0.008, 0.018);
uniform vec3 star_tint_cool : source_color = vec3(0.84, 0.93, 1.00);
uniform vec3 star_tint_warm : source_color = vec3(1.00, 0.94, 0.80);
uniform sampler2D ripple_normal : hint_normal, repeat_enable, filter_linear_mipmap;
uniform float ripple_scale = 0.14;
uniform float ripple_speed = 0.020;
uniform float ripple_strength : hint_range(0.0, 0.5) = 0.042;
uniform float glamour_intensity : hint_range(0.0, 1.0) = 1.0;
uniform float star_hdr_boost : hint_range(0.5, 6.0) = 4.9;
uniform float star_density_scale : hint_range(12.0, 96.0) = 62.0;

// Expanding radial Riddle-of-Reflection dissolve ring (< 0.0 disables and uses glamour_intensity directly)
uniform float resolve_ripple_radius = -1.0;
uniform vec2 resolve_origin_xz = vec2(97.2, 10.0);
uniform float resolve_ripple_width : hint_range(0.5, 16.0) = 5.5;
uniform vec3 resolve_ring_color : source_color = vec3(0.84, 0.91, 0.96);

varying vec3 v_world_pos;

float hash21(vec2 p) {
	p = fract(p * vec2(234.34, 435.345));
	p += dot(p, p + 34.23);
	return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
	float n = sin(dot(p, vec2(41.0, 289.0)));
	return fract(vec2(262144.0, 32768.0) * n);
}

// Crisp anti-aliased procedural star cell layer
vec3 star_layer(vec2 uv, float scale, float threshold, float size_min, float size_max, float twinkle_time) {
	vec2 gv = fract(uv * scale) - 0.5;
	vec2 id = floor(uv * scale);
	vec2 rnd = hash22(id);
	float chance = hash21(id + vec2(17.3, 9.1));
	if (chance < threshold) {
		return vec3(0.0);
	}
	vec2 offset = (rnd - 0.5) * 0.68;
	float d = length(gv - offset);
	float star_size = mix(size_min, size_max, fract(chance * 31.7));
	float core = smoothstep(star_size, star_size * 0.12, d);
	float halo = exp(-d * (13.0 / max(star_size, 0.02))) * 0.40;
	float twinkle = 0.78 + 0.22 * sin(twinkle_time * (1.2 + rnd.x * 2.4) + rnd.y * 6.2831);
	vec3 col = mix(star_tint_cool, star_tint_warm, smoothstep(0.62, 0.94, rnd.y));
	return col * (core + halo) * twinkle;
}

vec3 sample_winter_starfield(vec3 refl_dir, vec3 world_pos, float t) {
	// Blend stereographic reflected sky coords with gentle world-space projection so low grazing
	// angles from the Upper Dry Basalt Shelf (+1.65m) stay rich with dense winter constellations!
	vec3 r = normalize(refl_dir);
	vec2 stereo_uv = r.xz / (abs(r.y) + 0.42);
	vec2 world_uv = world_pos.xz * 0.015 + r.xz * 0.35;
	vec2 sky_uv = mix(stereo_uv, world_uv, 0.42);

	// 4 octaves: TAA-resilient crisp highland stardust carpet, winter stars, constellations, rare bright glints
	vec3 s0 = star_layer(world_uv + vec2(3.7, -1.9), star_density_scale * 1.10, 0.32, 0.036, 0.074, t * 1.1) * 0.95;
	vec3 s1 = star_layer(sky_uv + vec2(1.3, 2.7), star_density_scale * 1.35, 0.38, 0.038, 0.078, t) * 1.15;
	vec3 s2 = star_layer(sky_uv * 1.12 - vec2(4.1, 0.8), star_density_scale * 0.80, 0.56, 0.046, 0.095, t * 0.85) * 1.65;
	vec3 s3 = star_layer(sky_uv * 0.78 + vec2(7.4, -3.2), star_density_scale * 0.46, 0.72, 0.056, 0.115, t * 0.65) * 2.45;

	// Cold indigo Milky Way veil sweeping diagonally across the obsidian tarn
	float band = exp(-pow((sky_uv.x * 0.58 + sky_uv.y * 0.81 - 0.10) * 1.55, 2.0));
	float veil_noise = 0.5 + 0.5 * sin(sky_uv.x * 6.5 + sin(sky_uv.y * 5.2));
	vec3 milky_veil = vec3(0.024, 0.048, 0.086) * band * (0.45 + 0.55 * veil_noise);

	return night_void_color + milky_veil + (s0 + s1 + s2 + s3);
}

void vertex() {
	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec2 uv_a = v_world_pos.xz * ripple_scale + vec2(TIME * ripple_speed, TIME * ripple_speed * 0.55);
	vec2 uv_b = v_world_pos.xz * ripple_scale * 1.72 - vec2(TIME * ripple_speed * 0.82, -TIME * ripple_speed * 0.44);
	vec2 uv_c = v_world_pos.xz * (ripple_scale * 0.42) + vec2(TIME * ripple_speed * 0.35, -TIME * ripple_speed * 0.25);
	vec3 na = texture(ripple_normal, uv_a).rgb * 2.0 - 1.0;
	vec3 nb = texture(ripple_normal, uv_b).rgb * 2.0 - 1.0;
	vec3 nc = texture(ripple_normal, uv_c).rgb * 2.0 - 1.0;

	// Optional expanding silver-pearl resolution ripple dissolving glamour outward from resolve_origin_xz
	float effective_glamour = glamour_intensity;
	float ring_glow = 0.0;
	vec2 ring_normal_offset = vec2(0.0);
	if (resolve_ripple_radius >= 0.0) {
		vec2 from_origin = v_world_pos.xz - resolve_origin_xz;
		float r_dist = length(from_origin);
		float edge_jitter = (na.x + nb.y) * 0.95;
		float signed_d = (r_dist + edge_jitter) - resolve_ripple_radius;
		float radial_glamour = smoothstep(-resolve_ripple_width * 0.45, resolve_ripple_width * 0.55, signed_d);
		effective_glamour = radial_glamour;
		float ring_env = smoothstep(0.0, 1.8, resolve_ripple_radius) * (1.0 - smoothstep(92.0, 122.0, resolve_ripple_radius));
		float ring_band = exp(-pow(signed_d / max(resolve_ripple_width * 0.34, 0.25), 2.0));
		float trailing_echo = exp(-pow((signed_d + resolve_ripple_width * 0.95) / max(resolve_ripple_width * 0.28, 0.25), 2.0)) * 0.35;
		ring_glow = (ring_band + trailing_echo) * ring_env;
		vec2 radial_dir = from_origin / max(r_dist, 0.001);
		float wave_slope = sin(clamp(signed_d / max(resolve_ripple_width * 0.35, 0.25), -3.14159, 3.14159)) * ring_band * ring_env;
		ring_normal_offset = radial_dir * wave_slope * 0.16;
	}

	// Stronger crisp ripples when honest overcast sky reflects (effective_glamour == 0.0);
	// calmer obsidian mirror under Kelpie glamour (effective_glamour == 1.0)
	float eff_ripple = mix(ripple_strength * 4.2, ripple_strength * 0.95, effective_glamour);
	vec2 ripple_xy = (na.xy * 0.55 + nb.xy * 0.45 + nc.xy * 0.35) * eff_ripple + ring_normal_offset;
	vec3 n_world = normalize(vec3(ripple_xy.x, 1.0, ripple_xy.y));

	vec3 view_world = normalize(CAMERA_POSITION_WORLD - v_world_pos);
	float ndotv = clamp(dot(n_world, view_world), 0.0, 1.0);
	float fresnel = 0.04 + 0.96 * pow(1.0 - ndotv, 3.4);

	// Deterministic reflection vector perturbed by wind ripples (zero SSR)
	vec3 refl_dir = reflect(-view_world, n_world);
	vec3 stars = sample_winter_starfield(refl_dir, v_world_pos, TIME) * star_hdr_boost;

	// Honest overcast slate reflection (effective_glamour == 0.0):
	// Rippled deeper slate troughs (#283640) vs silver-slate wind crests (#4F606C-#6E7F8A) + cloud catspaws
	float wave_crest = clamp(0.5 + (na.x + nb.y) * 1.35 + nc.x * 0.85, 0.0, 1.0);
	float cloud_catspaw = 0.5 + 0.5 * sin(v_world_pos.x * 0.085 + sin(v_world_pos.z * 0.065) * 1.6 + TIME * 0.14);
	float wind_streak = 0.5 + 0.5 * sin(v_world_pos.z * 0.52 + v_world_pos.x * 0.14 + na.y * 2.4 - TIME * 0.45);
	vec3 honest_sky_band = mix(overcast_deep_color, overcast_reflect_color, clamp(wave_crest * 0.62 + cloud_catspaw * 0.38, 0.0, 1.0));
	honest_sky_band *= (0.86 + 0.24 * wind_streak);
	vec3 honest_albedo = mix(peat_water_color * 2.2 + overcast_deep_color * 0.45, honest_sky_band, clamp(0.28 + fresnel * 0.72, 0.0, 1.0));

	// Glamour active (effective_glamour == 1.0): ink-black obsidian peat void holding impossible winter stars
	vec3 glamour_albedo = mix(peat_water_color * 0.38, vec3(0.008, 0.016, 0.032), fresnel * 0.42);
	vec3 water_albedo = mix(honest_albedo, glamour_albedo, effective_glamour);
	ALBEDO = mix(water_albedo, resolve_ring_color * 0.75, clamp(ring_glow * 0.55, 0.0, 0.65));

	// Crisp needle-sharp stars visible from steep gaze AND across grazing tarn expanse + silver-pearl resolve wave
	float star_visibility = mix(0.88, 1.38, fresnel);
	EMISSION = stars * effective_glamour * star_visibility + resolve_ring_color * ring_glow * 1.45;

	// Suppress grey overcast sky IBL washout under active glamour; restore rippled reflective slate when resolved
	ROUGHNESS = mix(0.18 + (1.0 - wave_crest) * 0.14, 0.88, effective_glamour);
	SPECULAR = mix(0.62, 0.04, effective_glamour);
	NORMAL = normalize((VIEW_MATRIX * vec4(n_world, 0.0)).xyz);
}
