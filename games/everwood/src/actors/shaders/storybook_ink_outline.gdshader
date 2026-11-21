// The storybook ink line (docs/26_CHARACTER_DESIGN_LANGUAGE.md §5): a thin warm-umber
// contour round every person's silhouette and big overlaps, about ink_width
// pixels wide at any distance, never black and never thick. It is the hero
// material's next pass: the same skinned surface drawn again, back faces only,
// pushed out along its normal in screen space.
shader_type spatial;
render_mode unshaded, cull_front, depth_draw_opaque, shadows_disabled, ambient_light_disabled, fog_disabled;

uniform vec4 ink_color : source_color = vec4(0.17, 0.11, 0.08, 1.0);
// The line's width in pixels on a 1080-line screen (thinner in a smaller split-screen view).
uniform float ink_width = 1.7;
// The hero's own near-camera fade (storybook_hero_atelier's camera_fade_distance): no line where the hero is gone.
uniform float camera_fade_distance = 1.1;
// A kin of sea-fret (storybook_kin_atelier's mist band) thins to wisps near the ground: no line below
// this rest height there (-1, the default for every person: never).
uniform float mist_cut = -1.0;

void vertex() {
	vec4 clip = PROJECTION_MATRIX * (MODELVIEW_MATRIX * vec4(VERTEX, 1.0));
	vec3 view_normal = normalize((MODELVIEW_MATRIX * vec4(NORMAL, 0.0)).xyz);
	vec2 push = (PROJECTION_MATRIX * vec4(view_normal, 0.0)).xy;
	float length_push = length(push);
	if (length_push > 0.0001) {
		push /= length_push;
	}
	float pixels = ink_width * VIEWPORT_SIZE.y / 1080.0;
	// Subtle, refined outer contour (0.42x on garments, 0.22x on outer hair tips, 0.0 on internal facial features)
	// so the character reads as a tactile 3D sculpted maquette without dark outline smudges on the face or hair.
	if (COLOR.b > 0.84 && COLOR.b < 0.88) {
		pixels *= mix(0.0, 0.28, smoothstep(0.82, 0.99, COLOR.r));
	} else if (COLOR.b > 0.75) {
		pixels *= 0.25;
	} else {
		pixels *= mix(0.15, 0.45, smoothstep(0.65, 0.95, COLOR.r));
	}
	clip.xy += push * pixels * 2.0 / VIEWPORT_SIZE * clip.w;
	POSITION = clip;
}

void fragment() {
	if (length(VERTEX) < camera_fade_distance) {
		discard;
	}
	// Never draw inverted-hull ink lines around embedded facial sub-meshes (lips, sclera, iris, pupil, nose bridge/tip, inner ear).
	if (COLOR.b > 0.775 && COLOR.b < 0.805) {
		discard;
	}
	if (COLOR.b > 0.88) {
		discard;
	}
	if (COLOR.b > 0.755 && COLOR.b < 0.775 && (COLOR.g > 0.05 || COLOR.r < 0.92)) {
		discard;
	}
	// Skip inverted-hull ink pass on double-sided inner linings (COLOR.r == 0.05; regular hero AO is >= 0.25).
	if (COLOR.r < 0.15) {
		discard;
	}
	if (mist_cut > 0.0 && COLOR.b > 0.71 && COLOR.b < 0.755 && UV2.x < mist_cut) {
		discard;
	}
	ALBEDO = ink_color.rgb;
}
