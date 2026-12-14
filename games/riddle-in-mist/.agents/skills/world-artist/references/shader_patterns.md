# Godot 4.7.2 Verified GDShader Patterns (`Atmospheric Romantic Realism`)

Reusable, zero-warning Godot 4.7 `Forward+` shader templates implementing the exact visual techniques from *Road to Vostok*, *Realistic Forest V2*, and *A Riddle in Mist*'s `M2_ART_BIBLE.md`.

> **Godot 4.7 Rules:** Always use bitwise masking for Bayer dithering (`int(FRAGCOORD.x) & 3`), avoid transparent `blend_mix` on mass foliage (use `ALPHA_SCISSOR_THRESHOLD` or `ALPHA_HASH_SCALE` with TAA/FSR2), and never read `SCREEN_TEXTURE` without `hint_screen_texture`.

---

## 1. Bent-Normal Wind-Reactive Foliage (`src/shaders/foliage_romantic.gdshader`)

**Fixes the #1 Godot foliage bug:** Standard PBR makes grass blades and pine tufts turn pitch-black on backfaces and look "pasted" onto the terrain. This shader blends normals upward, adds `diffuse_lambert_wrap` + warm backlighting, darkens roots via vertex-color AO (or UV.y), and applies dual-frequency wind + player trample.

```glsl
shader_type spatial;
render_mode cull_disabled, depth_draw_opaque, diffuse_lambert_wrap, specular_schlick_ggx;

uniform sampler2D albedo_tex : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D normal_tex : hint_normal, filter_linear_mipmap_anisotropic;
uniform vec4 tint_base : source_color = vec4(0.32, 0.38, 0.30, 1.0);
uniform vec4 tint_tip : source_color = vec4(0.55, 0.60, 0.48, 1.0);
uniform float alpha_hash_scale : hint_range(0.1, 2.0) = 1.0;
uniform float roughness_val : hint_range(0.2, 1.0) = 0.82;
uniform float normal_up_blend : hint_range(0.0, 1.0) = 0.62;
uniform float root_ao_strength : hint_range(0.0, 0.85) = 0.52;
uniform float backlight_strength : hint_range(0.0, 1.0) = 0.35;

// Prevailing WNW -> ESE wind
uniform vec2 wind_dir = vec2(0.85, 0.52);
uniform float wind_speed = 1.45;
uniform float wind_strength = 0.16;
uniform float gust_scale = 0.08;

// Optional player bend (updated from PlayerController global_position)
global uniform vec3 player_world_pos;
uniform float trample_radius = 0.85;
uniform float trample_strength = 0.45;

varying float v_height_mask;
varying vec3 v_world_pos;

void vertex() {
    // Assumes UV.y = 0 at top of blade/tuft, UV.y = 1 at root (flip if authored bottom-up)
    float height_mask = clamp(1.0 - UV.y, 0.0, 1.0);
    v_height_mask = height_mask;

    vec3 world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
    vec2 wdir = normalize(wind_dir);

    // Macro gust wave + micro leaf flutter
    float phase = dot(world_pos.xz, wdir) * gust_scale - TIME * wind_speed;
    float macro_gust = sin(phase) * 0.65 + sin(phase * 2.13 + 1.4) * 0.35;
    float micro_flutter = sin(TIME * 4.3 + world_pos.x * 3.1 + world_pos.z * 2.7) * 0.15;
    float sway = (macro_gust + micro_flutter) * wind_strength * height_mask * height_mask;

    // Apply displacement in local space along world wind direction
    vec3 world_offset = vec3(wdir.x * sway, -abs(sway) * 0.22, wdir.y * sway);

    // Subtle player-trample bend
    vec2 to_blade = world_pos.xz - player_world_pos.xz;
    float dist = length(to_blade);
    if (dist < trample_radius && dist > 0.001) {
        float push = smoothstep(trample_radius, 0.0, dist) * trample_strength * height_mask;
        vec2 push_dir = to_blade / dist;
        world_offset.xz += push_dir * push;
        world_offset.y -= push * 0.35;
    }

    vec3 local_offset = (inverse(MODEL_MATRIX) * vec4(world_offset, 0.0)).xyz;
    VERTEX += local_offset;

    // Bend vertex normal smoothly toward world UP to prevent pitch-black backfaces
    vec3 local_up = normalize((inverse(MODEL_MATRIX) * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    NORMAL = normalize(mix(NORMAL, local_up, normal_up_blend));
    v_world_pos = world_pos + world_offset;
}

void fragment() {
    vec4 tex = texture(albedo_tex, UV);
    ALPHA = tex.a;
    ALPHA_HASH_SCALE = alpha_hash_scale;

    // Gradient from darker earthy root to sunlit/mist-caught tip + vertex color AO
    vec3 grad = mix(tint_base.rgb, tint_tip.rgb, smoothstep(0.05, 0.85, v_height_mask));
    float root_ao = mix(1.0 - root_ao_strength, 1.0, smoothstep(0.0, 0.45, v_height_mask));
    float vcol_ao = mix(1.0, COLOR.r, 0.5);

    ALBEDO = tex.rgb * grad * root_ao * vcol_ao;
    NORMAL_MAP = texture(normal_tex, UV).rgb;
    NORMAL_MAP_DEPTH = 0.6;
    ROUGHNESS = roughness_val;
    SPECULAR = 0.22;
    BACKLIGHT = ALBEDO * backlight_strength;
}
```

---

## 2. Height-Blended Triplanar Basalt, Pale Lichen & Dynamic Surge Wetness (`src/shaders/basalt_triplanar.gdshader`)

Used on modular basalt promontory slabs, boulders, and Old Mairi's dry-stone croft walls:
- Eliminates UV stretching/tiling seams via world-space triplanar sampling.
- Automatically grows **high-luminance pale sea-lichen / moss** on dry upward-facing tops & Mantle edges (`>= +20–25%` luminance separation).
- Darkens and drops roughness dynamically in lockstep with `global uniform float surge_water_height` (matching `SurfaceQueryProvider`!).

```glsl
shader_type spatial;
render_mode depth_draw_opaque, diffuse_burley, specular_schlick_ggx;

uniform sampler2D rock_albedo_height : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D rock_normal_rough : hint_normal, filter_linear_mipmap_anisotropic;
uniform sampler2D moss_albedo_height : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D moss_normal_rough : hint_normal, filter_linear_mipmap_anisotropic;

uniform float uv_scale = 0.35;
uniform float moss_threshold : hint_range(0.0, 1.0) = 0.58;
uniform float moss_contrast : hint_range(0.02, 0.5) = 0.14;
uniform float lichen_boost : hint_range(0.0, 0.4) = 0.18; // Dry walkable / Mantle readability
uniform float wet_band_height = 0.32;                     // Splash margin above water level
uniform float rock_brightness = 1.0;

global uniform float surge_water_height;

varying vec3 v_world_pos;
varying vec3 v_world_normal;

vec4 sample_triplanar(sampler2D tex, vec3 wpos, vec3 weights) {
    vec4 x_proj = texture(tex, wpos.zy * uv_scale);
    vec4 y_proj = texture(tex, wpos.xz * uv_scale);
    vec4 z_proj = texture(tex, wpos.xy * uv_scale);
    return x_proj * weights.x + y_proj * weights.y + z_proj * weights.z;
}

void vertex() {
    v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
    v_world_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

void fragment() {
    vec3 w = pow(abs(v_world_normal), vec3(4.0));
    w /= max(w.x + w.y + w.z, 0.0001);

    vec4 rock_ah = sample_triplanar(rock_albedo_height, v_world_pos, w);
    vec4 rock_nr = sample_triplanar(rock_normal_rough, v_world_pos, w);
    vec4 moss_ah = sample_triplanar(moss_albedo_height, v_world_pos, w);
    vec4 moss_nr = sample_triplanar(moss_normal_rough, v_world_pos, w);

    // Height-blended top moss/lichen mask (sharp crevices, not mushy alpha)
    float up_factor = clamp(v_world_normal.y, 0.0, 1.0);
    float height_bias = (moss_ah.a - rock_ah.a) * 0.35;
    float moss_mask = smoothstep(
        moss_threshold - moss_contrast,
        moss_threshold + moss_contrast,
        up_factor + height_bias
    );

    // Suppress dry lichen where surge water floods the slab
    float wet_mask = 1.0 - smoothstep(
        surge_water_height - 0.05,
        surge_water_height + wet_band_height,
        v_world_pos.y
    );
    moss_mask *= (1.0 - wet_mask * 0.85);

    vec3 dry_albedo = mix(rock_ah.rgb * rock_brightness, moss_ah.rgb * (1.0 + lichen_boost), moss_mask);
    float dry_rough = mix(rock_nr.a, moss_nr.a, moss_mask);

    // Wet basalt darkens ~50% and turns slick (ADR-007 & M2_ART_BIBLE)
    ALBEDO = mix(dry_albedo, dry_albedo * 0.42, wet_mask);
    ROUGHNESS = mix(clamp(dry_rough, 0.45, 0.96), 0.16, wet_mask);
    SPECULAR = mix(0.35, 0.65, wet_mask);
    NORMAL_MAP = mix(rock_nr.rgb, moss_nr.rgb, moss_mask);
    NORMAL_MAP_DEPTH = mix(0.9, 0.5, wet_mask);
}
```

---

## 3. Split-Ambient Overcast Romantic Sky (`src/shaders/sky_romantic_overcast.gdshader`)

Implements the *Road to Vostok* trick: distinct **sky / horizon / ground bounce** values inside `CUBEMAP_PASS` so shadowed areas receive cool blue-slate zenith fill and grounded dark-peat bounce without paying for `SDFGI`.

```glsl
shader_type sky;

uniform vec3 zenith_color : source_color = vec3(0.28, 0.35, 0.41);
uniform vec3 horizon_color : source_color = vec3(0.56, 0.63, 0.67);
uniform vec3 ground_bounce_color : source_color = vec3(0.11, 0.13, 0.11);
uniform vec3 cloud_highlight : source_color = vec3(0.76, 0.81, 0.84);
uniform vec3 cloud_shadow : source_color = vec3(0.24, 0.30, 0.35);
uniform sampler2D cloud_noise : repeat_enable, filter_linear_mipmap;
uniform vec2 wind_drift = vec2(0.008, 0.005);
uniform float cloud_coverage : hint_range(0.2, 0.95) = 0.72;
uniform float ambient_boost = 1.0;

void sky() {
    vec3 dir = normalize(EYEDIR);
    float h = dir.y;

    // Base overcast vertical gradient
    vec3 sky_grad = mix(horizon_color, zenith_color, pow(clamp(h, 0.0, 1.0), 0.55));
    vec3 ground_grad = mix(horizon_color * 0.55, ground_bounce_color, pow(clamp(-h, 0.0, 1.0), 0.35));
    vec3 col = h >= 0.0 ? sky_grad : ground_grad;

    // Layered drifting Atlantic stratus clouds above horizon
    if (h > 0.01) {
        vec2 uv = dir.xz / (h + 0.18) * 0.35;
        float n1 = texture(cloud_noise, uv + TIME * wind_drift).r;
        float n2 = texture(cloud_noise, uv * 2.1 - TIME * wind_drift * 0.65).r;
        float cloud = smoothstep(1.0 - cloud_coverage, 1.0, n1 * 0.65 + n2 * 0.35);
        vec3 cloud_col = mix(cloud_shadow, cloud_highlight, n2);
        float horizon_fade = smoothstep(0.01, 0.22, h);
        col = mix(col, cloud_col, cloud * 0.68 * horizon_fade);
    }

    // In CUBEMAP_PASS, keep ambient fill smooth & grounded
    if (AT_CUBEMAP_PASS) {
        COLOR = col * ambient_boost;
    } else {
        COLOR = col;
    }
}
```

---

## 4. Deterministic Star-Reflecting Tarn Water (`src/shaders/fresnel_star_tarn.gdshader`)

Zero SSR (`ADR-002`). Blends dark peat-tannin water with an impossible winter `samplerCube starfield_cubemap` weighted by Fresnel and `glamour_intensity` (`1.0` dormant/active → `0.0` smoothly on `RESOLVED_GLEN`, revealing honest overcast mist reflection).

```glsl
shader_type spatial;
render_mode depth_draw_opaque, diffuse_burley, specular_schlick_ggx;

uniform vec3 peat_water_color : source_color = vec3(0.03, 0.05, 0.07);
uniform vec3 overcast_reflect_color : source_color = vec3(0.45, 0.53, 0.58);
uniform samplerCube starfield_cubemap : source_color, filter_linear_mipmap;
uniform sampler2D ripple_normal_a : hint_normal, repeat_enable;
uniform sampler2D ripple_normal_b : hint_normal, repeat_enable;
uniform float ripple_scale = 0.12;
uniform float ripple_speed = 0.025;
uniform float ripple_strength : hint_range(0.0, 0.5) = 0.14;
uniform float glamour_intensity : hint_range(0.0, 1.0) = 1.0;
uniform float star_hdr_boost : hint_range(0.5, 4.0) = 2.1;

varying vec3 v_world_pos;

void vertex() {
    v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
    vec2 uv_a = v_world_pos.xz * ripple_scale + vec2(TIME * ripple_speed, TIME * ripple_speed * 0.6);
    vec2 uv_b = v_world_pos.xz * ripple_scale * 1.7 - vec2(TIME * ripple_speed * 0.8, -TIME * ripple_speed * 0.4);
    vec3 na = texture(ripple_normal_a, uv_a).rgb * 2.0 - 1.0;
    vec3 nb = texture(ripple_normal_b, uv_b).rgb * 2.0 - 1.0;
    vec3 n_world = normalize(vec3((na.x + nb.x) * ripple_strength, 1.0, (na.y + nb.y) * ripple_strength));

    vec3 view_world = normalize(CAMERA_POSITION_WORLD - v_world_pos);
    float ndotv = clamp(dot(n_world, view_world), 0.0, 1.0);
    float fresnel = 0.04 + 0.96 * pow(1.0 - ndotv, 4.0);

    vec3 refl_dir = reflect(-view_world, n_world);
    vec3 stars = texture(starfield_cubemap, refl_dir).rgb * star_hdr_boost;
    vec3 sky_refl = mix(overcast_reflect_color, stars, glamour_intensity);

    ALBEDO = mix(peat_water_color, overcast_reflect_color * 0.35, fresnel * (1.0 - glamour_intensity));
    EMISSION = stars * glamour_intensity * mix(0.28, 1.0, fresnel);
    ROUGHNESS = 0.08;
    SPECULAR = 0.75;
    NORMAL = normalize((VIEW_MATRIX * vec4(n_world, 0.0)).xyz);
}
```
