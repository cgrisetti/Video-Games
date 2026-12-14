shader_type spatial;
render_mode depth_draw_opaque, diffuse_burley, specular_schlick_ggx;

// Dark Highland peat-tarn pool water with animated wind ripples & Fresnel overcast sky sheen
// (Zero SSR; compatible with future starfield cubemap glamour in M2.1).

uniform vec3 peat_water_color : source_color = vec3(0.025, 0.04, 0.05);
uniform vec3 sky_reflect_color : source_color = vec3(0.46, 0.54, 0.59);
uniform sampler2D ripple_normal : hint_normal, repeat_enable, filter_linear_mipmap;
uniform float ripple_scale = 0.14;
uniform float ripple_speed = 0.022;
uniform float ripple_strength : hint_range(0.0, 0.5) = 0.12;

varying vec3 v_world_pos;

void vertex() {
	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec2 uv_a = v_world_pos.xz * ripple_scale + vec2(TIME * ripple_speed, TIME * ripple_speed * 0.55);
	vec2 uv_b = v_world_pos.xz * ripple_scale * 1.65 - vec2(TIME * ripple_speed * 0.75, -TIME * ripple_speed * 0.40);
	vec3 na = texture(ripple_normal, uv_a).rgb * 2.0 - 1.0;
	vec3 nb = texture(ripple_normal, uv_b).rgb * 2.0 - 1.0;
	vec3 n_world = normalize(vec3((na.x + nb.x) * ripple_strength, 1.0, (na.y + nb.y) * ripple_strength));

	vec3 view_world = normalize(CAMERA_POSITION_WORLD - v_world_pos);
	float ndotv = clamp(dot(n_world, view_world), 0.0, 1.0);
	float fresnel = 0.04 + 0.96 * pow(1.0 - ndotv, 4.2);

	ALBEDO = mix(peat_water_color, sky_reflect_color * 0.52, fresnel * 0.85);
	ROUGHNESS = 0.07;
	SPECULAR = 0.82;
	NORMAL = normalize((VIEW_MATRIX * vec4(n_world, 0.0)).xyz);
}
