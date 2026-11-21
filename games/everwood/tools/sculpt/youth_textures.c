// Generates 2048x2048 PBR textures for the Level 1 Youth Hero (Laika / Stop-Motion Clay & Wool):
//   assets/textures/heroes/youth_albedo.png     (RGB Albedo)
//   assets/textures/heroes/youth_normal.png     (RGB Tangent-Space Normal Map)
//   assets/textures/heroes/youth_roughness.png  (R=Roughness, G=AO, B=SSS/Fuzz mask)
// Compile: clang -O3 tools/sculpt/youth_textures.c -lm -lz -o /tmp/youth_textures

#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <zlib.h>

#define TEX_W 2048
#define TEX_H 2048

static float clampf(float x, float a, float b) { return x < a ? a : (x > b ? b : x); }
static float lerpf(float a, float b, float t) { return a + (b - a) * t; }
static float smoothstepf(float e0, float e1, float x) {
    float t = clampf((x - e0) / (e1 - e0), 0.0f, 1.0f);
    return t * t * (3.0f - 2.0f * t);
}

static uint32_t hash2i(int x, int y) {
    uint32_t h = (uint32_t)(x * 374761393 + y * 668265263);
    h = (h ^ (h >> 13)) * 1274126177u;
    return h ^ (h >> 16);
}
static float hash2f(int x, int y) { return (float)(hash2i(x, y) & 0xFFFFFFu) / 16777216.0f; }

static float vnoise(float x, float y) {
    int xi = (int)floorf(x), yi = (int)floorf(y);
    float xf = x - xi, yf = y - yi;
    float u = xf * xf * (3.0f - 2.0f * xf);
    float v = yf * yf * (3.0f - 2.0f * yf);
    float a = hash2f(xi, yi), b = hash2f(xi + 1, yi);
    float c = hash2f(xi, yi + 1), d = hash2f(xi + 1, yi + 1);
    return lerpf(lerpf(a, b, u), lerpf(c, d, u), v);
}

static float fbm(float x, float y, int oct) {
    float sum = 0.0f, amp = 0.5f, freq = 1.0f, norm = 0.0f;
    for (int i = 0; i < oct; i++) {
        sum += vnoise(x * freq, y * freq) * amp;
        norm += amp;
        freq *= 2.03f;
        amp *= 0.5f;
    }
    return sum / norm;
}

static void put_be32(uint8_t *p, uint32_t v) {
    p[0] = (uint8_t)(v >> 24);
    p[1] = (uint8_t)(v >> 16);
    p[2] = (uint8_t)(v >> 8);
    p[3] = (uint8_t)(v);
}

static void write_chunk(FILE *f, const char type[4], const uint8_t *data, uint32_t len) {
    uint8_t hdr[8];
    put_be32(hdr, len);
    memcpy(hdr + 4, type, 4);
    fwrite(hdr, 1, 8, f);
    if (len > 0) fwrite(data, 1, len, f);
    uLong crc = crc32(0L, Z_NULL, 0);
    crc = crc32(crc, (const Bytef *)type, 4);
    if (len > 0) crc = crc32(crc, data, len);
    uint8_t cb[4];
    put_be32(cb, (uint32_t)crc);
    fwrite(cb, 1, 4, f);
}

static int save_png_rgb(const char *path, const uint8_t *rgb, int w, int h) {
    FILE *f = fopen(path, "wb");
    if (!f) { perror(path); return 0; }
    static const uint8_t sig[8] = {137, 80, 78, 71, 13, 10, 26, 10};
    fwrite(sig, 1, 8, f);

    uint8_t ihdr[13];
    put_be32(ihdr, (uint32_t)w);
    put_be32(ihdr + 4, (uint32_t)h);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 2; // RGB
    ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
    write_chunk(f, "IHDR", ihdr, 13);

    size_t row_bytes = (size_t)w * 3 + 1;
    size_t raw_len = row_bytes * (size_t)h;
    uint8_t *raw = (uint8_t *)malloc(raw_len);
    for (int y = 0; y < h; y++) {
        raw[y * row_bytes] = 0; // filter None
        memcpy(raw + y * row_bytes + 1, rgb + (size_t)y * w * 3, (size_t)w * 3);
    }
    uLongf comp_len = compressBound((uLong)raw_len);
    uint8_t *comp = (uint8_t *)malloc(comp_len);
    compress2(comp, &comp_len, raw, (uLong)raw_len, 6);
    write_chunk(f, "IDAT", comp, (uint32_t)comp_len);
    write_chunk(f, "IEND", NULL, 0);
    free(raw);
    free(comp);
    fclose(f);
    return 1;
}

typedef struct {
    float r, g, b;
    float h;      // height for normal map
    float rough;
    float ao;
    float mask;   // B channel: 0.0=matte, 0.5=clay skin SSS, 1.0=wool fuzz
} Sample;

// Evaluate atlas pixel at UV (u, v) in [0, 1] x [0, 1].
// Atlas layout:
//   [0.00..0.50, 0.00..0.50] : Face & Skin (u_loc=0.5 front nose, v_loc=0 bottom neck .. 1 crown)
//   [0.50..1.00, 0.00..0.25] : Matte Sculpted Clay Hair + Eyebrows
//   [0.50..0.75, 0.25..0.50] : Soulful Warm Amber Eyes (polar UV centered at 0.5, 0.5)
//   [0.75..1.00, 0.25..0.50] : Left half: Carved Oak Sword; Right half: Weathered Bronze Brooch
//   [0.00..0.50, 0.50..1.00] : Heavy Woad-Dyed Blue Wool Cloak & Hood + Cream Darning Stitches
//   [0.50..0.75, 0.50..0.75] : Coarse Cream-Oat Linen Undertunic & Sleeves
//   [0.75..1.00, 0.50..0.75] : Dark Moss-Peat Patchwork Waistcoat
//   [0.50..0.75, 0.75..1.00] : Embossed Celtic Leather Satchel (left 80%) + Grimoire Pages (right 20%)
//   [0.75..1.00, 0.75..1.00] : Top half: Earth-Brown Trousers; Bottom half: Weathered Leather Boots
static Sample eval_atlas(float u, float v) {
    Sample s = {0.5f, 0.5f, 0.5f, 0.5f, 0.90f, 1.0f, 0.0f};

    if (u < 0.5f && v < 0.5f) {
        // --- 1. HUMAN-ACCURATE LUMINOUS LAIKA CLAY FACE, LIPS, EARS & SKIN ---
        float lu = u * 2.0f; // 0..1 around head (0.5 = front center)
        float lv = v * 2.0f; // 0..1 vertical (0 = neck base 1.455, 1 = crown 1.785)
        float dx = lu - 0.5f;
        float adx = fabsf(dx);

        // Warm sculpted Laika clay skin base + classic 3-zone human facial color temperature:
        //   Upper third (forehead): subtle sunlit golden-ochre
        //   Middle third (cheeks/nose/ears): warm rosy-terracotta blood-flow
        //   Lower third (jaw/chin): subtle cooler muted olive-umber plane depth
        float r = 0.82f, g = 0.59f, b = 0.45f;
        float forehead_z = smoothstepf(0.48f, 0.68f, lv);
        float lower_z = smoothstepf(0.26f, 0.14f, lv);
        r += forehead_z * 0.028f;
        g += forehead_z * 0.022f;
        b += forehead_z * 0.006f;
        r -= lower_z * 0.025f;
        g -= lower_z * 0.014f;
        b -= lower_z * 0.008f;

        // Organic warm/cool pigment mottling (hand-painted Laika polymer clay skin, never flat plastic)
        float mottle_w = fbm(lu * 18.0f + 1.3f, lv * 18.0f + 2.7f, 3) - 0.5f;
        float mottle_c = fbm(lu * 44.0f + 5.1f, lv * 44.0f + 0.9f, 3) - 0.5f;
        r += mottle_w * 0.045f + mottle_c * 0.022f;
        g += mottle_w * 0.026f + mottle_c * 0.018f;
        b += mottle_w * 0.014f + mottle_c * 0.022f;

        // Warm rosy flush across malar cheekbones, nose bridge/tip, and ear rims (lv aligned to new SDF!)
        float cheek_l = expf(-powf((dx - 0.105f) / 0.068f, 2.0f) - powf((lv - 0.355f) / 0.065f, 2.0f));
        float cheek_r = expf(-powf((dx + 0.105f) / 0.068f, 2.0f) - powf((lv - 0.355f) / 0.065f, 2.0f));
        float nose_tip = expf(-powf(dx / 0.034f, 2.0f) - powf((lv - 0.370f) / 0.040f, 2.0f));
        float ear_warm = expf(-powf((adx - 0.26f) / 0.055f, 2.0f) - powf((lv - 0.42f) / 0.085f, 2.0f));
        float flush = clampf((cheek_l + cheek_r) * 0.44f + nose_tip * 0.32f + ear_warm * 0.28f, 0.0f, 1.0f);
        r = lerpf(r, 0.87f, flush * 0.46f);
        g = lerpf(g, 0.48f, flush * 0.40f);
        b = lerpf(b, 0.37f, flush * 0.40f);

        // Subtle warm-sienna upper eyelid crease & lower lash-root definition (y = 1.602 -> lv = 0.445)
        float ulid_crease = expf(-powf((adx - 0.082f) / 0.036f, 2.0f) - powf((lv - 0.482f) / 0.014f, 2.0f));
        float llid_rim = expf(-powf((adx - 0.082f) / 0.034f, 2.0f) - powf((lv - 0.406f) / 0.009f, 2.0f));
        r *= (1.0f - ulid_crease * 0.06f - llid_rim * 0.05f);
        g *= (1.0f - ulid_crease * 0.09f - llid_rim * 0.07f);
        b *= (1.0f - ulid_crease * 0.10f - llid_rim * 0.08f);

        // Subtle warm shadow under nose tip (y = 1.568 -> lv = 0.342)
        float under_nose = expf(-powf(dx / 0.026f, 2.0f) - powf((lv - 0.344f) / 0.011f, 2.0f));
        r *= (1.0f - under_nose * 0.12f);
        g *= (1.0f - under_nose * 0.15f);
        b *= (1.0f - under_nose * 0.16f);

        // --- ANATOMICAL LIPS (mouth at y = 1.545 -> lv = 0.273, 1/3 down from nose to chin!) ---
        float mouth_w = 0.044f;
        float x_norm = clampf(adx / mouth_w, 0.0f, 1.4f);
        float smile_lv = 0.272f + 0.010f * powf(clampf(x_norm, 0.0f, 1.0f), 2.0f);
        // Cupid's bow upper border (M-shaped center dip)
        float bow_dip = 0.0035f * expf(-powf(adx / 0.010f, 2.0f));
        float bow_peaks = 0.0030f * expf(-powf((adx - 0.013f) / 0.011f, 2.0f));
        float upper_top = smile_lv + (0.0125f - bow_dip + bow_peaks) * smoothstepf(1.05f, 0.15f, x_norm);
        float lower_bot = smile_lv - 0.0155f * smoothstepf(1.05f, 0.12f, x_norm);

        float upper_lip_m = smoothstepf(smile_lv - 0.002f, smile_lv + 0.003f, lv) *
                            smoothstepf(upper_top + 0.003f, upper_top - 0.003f, lv) *
                            smoothstepf(1.05f, 0.72f, x_norm);
        float lower_lip_m = smoothstepf(lower_bot - 0.004f, lower_bot + 0.004f, lv) *
                            smoothstepf(smile_lv + 0.002f, smile_lv - 0.003f, lv) *
                            smoothstepf(1.02f, 0.68f, x_norm);
        float lip_m = clampf(upper_lip_m + lower_lip_m, 0.0f, 1.0f);
        // Subtle vertical lip micro-grain
        float lip_grain = sinf(dx * 520.0f + fbm(lu * 40.0f, lv * 40.0f, 2) * 3.0f) * 0.5f + 0.5f;

        // Upper lip: slightly deeper warm terracotta-rose (angled down from light)
        r = lerpf(r, 0.69f * (0.95f + 0.08f * lip_grain), upper_lip_m * 0.76f);
        g = lerpf(g, 0.39f * (0.95f + 0.08f * lip_grain), upper_lip_m * 0.76f);
        b = lerpf(b, 0.34f * (0.95f + 0.08f * lip_grain), upper_lip_m * 0.72f);
        // Lower lip: warmer sunlit coral-rose cushion catching gentle highlight
        float lower_hi = expf(-powf(dx / 0.022f, 2.0f) - powf((lv - (smile_lv - 0.007f)) / 0.005f, 2.0f));
        r = lerpf(r, 0.79f + lower_hi * 0.06f, lower_lip_m * 0.72f);
        g = lerpf(g, 0.47f + lower_hi * 0.05f, lower_lip_m * 0.72f);
        b = lerpf(b, 0.40f + lower_hi * 0.04f, lower_lip_m * 0.68f);

        // Clean, crisp closed smile seam + subtle warm corner dimples (modiolus)
        float seam = expf(-powf((lv - smile_lv) / 0.0026f, 2.0f)) * smoothstepf(1.04f, 0.78f, x_norm);
        float corner = expf(-powf((adx - mouth_w * 0.96f) / 0.009f, 2.0f) - powf((lv - (smile_lv + 0.001f)) / 0.006f, 2.0f));
        r = lerpf(r, 0.44f, clampf(seam * 0.65f + corner * 0.32f, 0.0f, 0.72f));
        g = lerpf(g, 0.23f, clampf(seam * 0.68f + corner * 0.34f, 0.0f, 0.74f));
        b = lerpf(b, 0.20f, clampf(seam * 0.65f + corner * 0.32f, 0.0f, 0.72f));

        // Soft labiomental shadow neatly under lower lip (y = 1.531 -> lv = 0.230)
        float labio_sh = expf(-powf(dx / 0.028f, 2.0f) - powf((lv - 0.236f) / 0.011f, 2.0f));
        r *= (1.0f - labio_sh * 0.09f);
        g *= (1.0f - labio_sh * 0.11f);
        b *= (1.0f - labio_sh * 0.11f);

        // Soft warm neck shadow below chin (y < 1.500 -> lv < 0.13)
        float under_jaw = smoothstepf(0.14f, 0.03f, lv);
        r *= lerpf(1.0f, 0.89f, under_jaw);
        g *= lerpf(1.0f, 0.86f, under_jaw);
        b *= lerpf(1.0f, 0.83f, under_jaw);

        // Organic multi-scale warm storybook freckles (jittered positions & varied sizes across nose & cheeks!)
        float freckle_zone = clampf((cheek_l + cheek_r) * 0.95f + nose_tip * 0.90f, 0.0f, 1.0f);
        float fm = 0.0f;
        for (int layer = 0; layer < 2; layer++) {
            float sc = (layer == 0) ? 135.0f : 210.0f;
            float fx = lu * sc + layer * 17.3f, fy = lv * sc + layer * 31.7f;
            int fxi = (int)floorf(fx), fyi = (int)floorf(fy);
            float jx = 0.25f + 0.50f * hash2f(fxi * 3 + layer, fyi * 5 + 1);
            float jy = 0.25f + 0.50f * hash2f(fxi * 7 + 2, fyi * 3 + layer);
            float fdist = hypotf(fx - (fxi + jx), fy - (fyi + jy));
            float chance = hash2f(fxi + layer * 97, fyi + layer * 53);
            if (chance > (layer == 0 ? 0.74f : 0.79f)) {
                float rad_f = lerpf(0.14f, 0.28f, hash2f(fxi * 11, fyi * 13));
                fm = fmaxf(fm, smoothstepf(rad_f, rad_f * 0.35f, fdist) * (layer == 0 ? 0.44f : 0.30f));
            }
        }
        fm *= freckle_zone;
        r = lerpf(r, 0.55f, fm);
        g = lerpf(g, 0.32f, fm);
        b = lerpf(b, 0.20f, fm);

        // Tactile matte Laika clay micro-pores & hand-worked surface grain
        float clay_med  = fbm(lu * 64.0f, lv * 64.0f, 3) - 0.5f;
        float clay_fine = fbm(lu * 150.0f, lv * 150.0f, 3) - 0.5f;
        float tone = 1.0f + clay_med * 0.035f + clay_fine * 0.025f;
        s.r = clampf(r * tone, 0.0f, 1.0f);
        s.g = clampf(g * tone, 0.0f, 1.0f);
        s.b = clampf(b * tone, 0.0f, 1.0f);
        s.h = 0.5f + clay_med * 0.09f + clay_fine * 0.11f + lip_m * (lip_grain - 0.5f) * 0.12f - seam * 0.22f;
        s.rough = lerpf(0.76f + clay_fine * 0.08f, 0.38f, lip_m * 0.80f);
        s.ao = clampf(1.0f - under_jaw * 0.14f - under_nose * 0.12f - labio_sh * 0.08f - seam * 0.18f, 0.68f, 1.0f);
        s.mask = 0.5f; // clay skin SSS
        return s;
    }

    if (u >= 0.5f && v < 0.25f) {
        // --- 2. MATTE SCULPTED CLAY HAIR & EYEBROWS ---
        float lu = (u - 0.5f) * 2.0f; // across lock
        float lv = v * 4.0f;          // 0=root .. 1=tip along lock
        // Lengthwise hand-carved polymer clay strand grooves
        float warp = fbm(lu * 12.0f, lv * 6.0f, 3) * 0.35f;
        float fine = sinf((lu * 26.0f + warp * 8.0f) * 6.283185f);
        float med = sinf((lu * 9.0f + warp * 4.0f) * 6.283185f);
        float groove = 0.5f + 0.30f * fine + 0.20f * med;
        float clay_tooth = fbm(lu * 90.0f, lv * 45.0f, 3);
        float root_ao = smoothstepf(0.0f, 0.42f, lv);
        float tip_warm = smoothstepf(0.55f, 1.0f, lv);

        float base_r = 0.36f, base_g = 0.24f, base_b = 0.16f;
        float shade = lerpf(0.66f, 1.08f, groove) * lerpf(0.68f, 1.04f, root_ao) * (0.94f + 0.12f * (clay_tooth - 0.5f));
        s.r = clampf(base_r * shade + tip_warm * 0.04f, 0.0f, 1.0f);
        s.g = clampf(base_g * shade + tip_warm * 0.025f, 0.0f, 1.0f);
        s.b = clampf(base_b * shade + tip_warm * 0.015f, 0.0f, 1.0f);
        s.h = 0.5f + (groove - 0.5f) * 0.45f + (clay_tooth - 0.5f) * 0.14f;
        s.rough = 0.97f; // 100% matte dry clay
        s.ao = lerpf(0.58f, 1.0f, root_ao) * lerpf(0.84f, 1.0f, groove);
        s.mask = 0.0f;
        return s;
    }

    if (u >= 0.5f && u < 0.75f && v >= 0.25f && v < 0.5f) {
        // --- 3. SOULFUL WARM AMBER-BROWN EYES ---
        float lu = (u - 0.5f) * 4.0f - 0.5f;
        float lv = (v - 0.25f) * 4.0f - 0.5f;
        float rad = hypotf(lu, lv);
        float ang = atan2f(lv, lu);
        // Warm ivory sclera with subtle edge shadow
        float r = 0.94f, g = 0.91f, b = 0.87f;
        float sclera_ao = smoothstepf(0.46f, 0.24f, rad);
        r *= lerpf(0.76f, 1.0f, sclera_ao);
        g *= lerpf(0.72f, 1.0f, sclera_ao);
        b *= lerpf(0.69f, 1.0f, sclera_ao);

        // Large, soulful warm amber-brown iris (rad < 0.345 -> fills ~55% of eye opening for warm youthful appeal!)
        float iris_m = smoothstepf(0.352f, 0.330f, rad);
        float limbal = smoothstepf(0.285f, 0.338f, rad) * iris_m;
        float fibers = 0.5f + 0.5f * sinf(ang * 36.0f + fbm(cosf(ang) * 4.0f, sinf(ang) * 4.0f, 2) * 5.0f);
        float ir_r = lerpf(0.50f, 0.32f, rad / 0.34f) * (0.88f + 0.24f * fibers);
        float ir_g = lerpf(0.31f, 0.18f, rad / 0.34f) * (0.86f + 0.26f * fibers);
        float ir_b = lerpf(0.15f, 0.09f, rad / 0.34f) * (0.86f + 0.22f * fibers);
        // Warm lower-iris honey crescent
        float gold_cres = smoothstepf(0.02f, 0.26f, lv) * smoothstepf(0.31f, 0.17f, rad);
        ir_r += gold_cres * 0.18f;
        ir_g += gold_cres * 0.13f;
        ir_b += gold_cres * 0.04f;
        // Dark limbal ring
        ir_r = lerpf(ir_r, 0.11f, limbal * 0.85f);
        ir_g = lerpf(ir_g, 0.07f, limbal * 0.85f);
        ir_b = lerpf(ir_b, 0.05f, limbal * 0.85f);
        r = lerpf(r, ir_r, iris_m);
        g = lerpf(g, ir_g, iris_m);
        b = lerpf(b, ir_b, iris_m);

        // Deep soulful pupil (rad < 0.165)
        float pupil = smoothstepf(0.174f, 0.155f, rad);
        r = lerpf(r, 0.035f, pupil);
        g = lerpf(g, 0.030f, pupil);
        b = lerpf(b, 0.030f, pupil);

        // Crisp painted studio catchlight + secondary glint
        float gl1 = smoothstepf(0.055f, 0.028f, hypotf(lu + 0.095f, lv + 0.095f));
        float gl2 = smoothstepf(0.026f, 0.010f, hypotf(lu - 0.085f, lv - 0.095f)) * 0.55f;
        float gl = clampf(gl1 + gl2, 0.0f, 1.0f);
        r = lerpf(r, 1.0f, gl);
        g = lerpf(g, 0.98f, gl);
        b = lerpf(b, 0.94f, gl);

        s.r = clampf(r, 0.0f, 1.0f);
        s.g = clampf(g, 0.0f, 1.0f);
        s.b = clampf(b, 0.0f, 1.0f);
        s.h = 0.5f;
        s.rough = lerpf(0.24f, 0.12f, iris_m);
        s.ao = 1.0f;
        s.mask = 0.0f;
        return s;
    }

    if (u >= 0.75f && v >= 0.25f && v < 0.5f) {
        // --- 4. CARVED OAK WOODEN SWORD (left half) & WEATHERED BRONZE BROOCH (right half) ---
        float lu = (u - 0.75f) * 4.0f; // 0..1
        float lv = (v - 0.25f) * 4.0f; // 0..1
        if (lu < 0.65f) {
            float xu = lu / 0.65f;
            float grain = fbm(xu * 24.0f, lv * 6.0f, 4);
            float rings = 0.5f + 0.5f * sinf(xu * 36.0f + grain * 8.0f + lv * 3.0f);
            float knot = sinf(xu * 22.0f + sinf(lv * 22.0f) * 1.6f) * cosf(lv * 22.0f - sinf(xu * 22.0f) * 1.6f);
            float carved = smoothstepf(0.35f, 0.52f, lv) * smoothstepf(0.68f, 0.52f, lv); // crossguard band
            float w = clampf(grain * 0.55f + rings * 0.45f, 0.0f, 1.0f);
            float r = lerpf(0.42f, 0.62f, w) * (1.0f + carved * knot * 0.14f);
            float g = lerpf(0.29f, 0.44f, w) * (1.0f + carved * knot * 0.14f);
            float b = lerpf(0.18f, 0.29f, w) * (1.0f + carved * knot * 0.14f);
            s.r = clampf(r, 0.0f, 1.0f);
            s.g = clampf(g, 0.0f, 1.0f);
            s.b = clampf(b, 0.0f, 1.0f);
            s.h = 0.5f + (w - 0.5f) * 0.35f + carved * knot * 0.28f;
            s.rough = 0.82f;
            s.ao = lerpf(0.84f, 1.0f, w);
            s.mask = 0.0f;
        } else {
            // Hammered antique bronze ring-brooch
            float xu = (lu - 0.65f) / 0.35f;
            float hammer = fbm(xu * 28.0f, lv * 28.0f, 3);
            float patina = fbm(xu * 10.0f + 5.0f, lv * 10.0f + 3.0f, 3);
            s.r = clampf(lerpf(0.46f, 0.72f, hammer) * lerpf(0.82f, 1.04f, patina), 0.0f, 1.0f);
            s.g = clampf(lerpf(0.38f, 0.59f, hammer) * lerpf(0.86f, 1.02f, patina), 0.0f, 1.0f);
            s.b = clampf(lerpf(0.21f, 0.33f, hammer) * lerpf(0.92f, 1.00f, patina), 0.0f, 1.0f);
            s.h = 0.5f + (hammer - 0.5f) * 0.32f;
            s.rough = lerpf(0.22f, 0.42f, 1.0f - hammer);
            s.ao = lerpf(0.72f, 1.0f, hammer);
            s.mask = 0.0f;
        }
        return s;
    }

    if (u < 0.5f && v >= 0.5f) {
        // --- 5. HEAVY WOAD-DYED BLUE WOOL CLOAK & HOOD + CREAM DARNING STITCHES ---
        float lu = u * 2.0f;          // 0..1 around cloak
        float lv = (v - 0.5f) * 2.0f; // 0=top cowl .. 1=bottom frayed hem
        // Chunky hand-loomed basket/twill wool threads
        float slub = fbm(lu * 24.0f, lv * 24.0f, 3);
        float warp = sinf((lu * 110.0f + slub * 1.4f) * 6.283185f);
        float weft = sinf((lv * 96.0f + slub * 1.4f) * 6.283185f);
        float checker = ((int)floorf(lu * 110.0f) + (int)floorf(lv * 96.0f)) & 1 ? 1.0f : -1.0f;
        float weave = (warp * 0.5f + weft * 0.5f) * 0.55f + checker * 0.22f;
        float boucle = fbm(lu * 72.0f, lv * 72.0f, 3);
        float macro_dye = fbm(lu * 6.0f + 2.0f, lv * 6.0f + 1.0f, 3);

        // Rich woad indigo-blue
        float r = 0.145f, g = 0.275f, b = 0.395f;
        float shade = (0.86f + 0.24f * macro_dye) * (0.90f + 0.16f * weave) * (0.92f + 0.16f * boucle);
        // Darkened weathered lower hem
        float hem_dark = smoothstepf(0.82f, 1.0f, lv);
        shade *= lerpf(1.0f, 0.72f, hem_dark);
        r *= shade; g *= shade; b *= shade;

        // Visible hand-stitched cream-oat darning patches & hem stitches (matching turnaround!)
        float stitch = 0.0f;
        // Scattered darning clusters
        for (int ci = 0; ci < 7; ci++) {
            float cx = fmodf(0.14f + ci * 0.137f, 0.88f) + 0.06f;
            float cy = (ci % 2 == 0) ? (0.80f + (ci % 3) * 0.04f) : (0.28f + (ci % 3) * 0.16f);
            float dx = fabsf(lu - cx), dy = fabsf(lv - cy);
            if (dx < 0.035f && dy < 0.018f) {
                float dash = smoothstepf(0.55f, 0.80f, sinf(lu * 240.0f * 6.283185f));
                float row = smoothstepf(0.45f, 0.78f, cosf((lv - cy) * 140.0f * 6.283185f));
                stitch = fmaxf(stitch, dash * row);
            }
        }
        // Subtle cream running stitch along hood seam (lv ~ 0.16)
        if (fabsf(lv - 0.16f) < 0.008f) {
            stitch = fmaxf(stitch, smoothstepf(0.4f, 0.8f, sinf(lu * 95.0f * 6.283185f)) * 0.85f);
        }
        r = lerpf(r, 0.74f, stitch * 0.80f);
        g = lerpf(g, 0.70f, stitch * 0.80f);
        b = lerpf(b, 0.62f, stitch * 0.80f);

        s.r = clampf(r, 0.0f, 1.0f);
        s.g = clampf(g, 0.0f, 1.0f);
        s.b = clampf(b, 0.0f, 1.0f);
        s.h = 0.5f + weave * 0.34f + (boucle - 0.5f) * 0.26f + stitch * 0.32f;
        s.rough = 0.96f;
        s.ao = clampf(lerpf(0.76f, 1.0f, 0.5f + 0.5f * weave) * lerpf(1.0f, 0.78f, hem_dark), 0.45f, 1.0f);
        s.mask = 1.0f; // wool micro-fuzz rim sheen!
        return s;
    }

    if (u >= 0.5f && u < 0.75f && v >= 0.5f && v < 0.75f) {
        // --- 6. COARSE CREAM-OAT HOMESPUN LINEN UNDERTUNIC & SLEEVES ---
        float lu = (u - 0.5f) * 4.0f;
        float lv = (v - 0.5f) * 4.0f;
        float slub = fbm(lu * 18.0f, lv * 18.0f, 3);
        float warp = sinf((lu * 95.0f + slub * 1.2f) * 6.283185f);
        float weft = sinf((lv * 95.0f + slub * 1.2f) * 6.283185f);
        float weave = 0.5f * (warp + weft);
        float wear = fbm(lu * 7.0f, lv * 7.0f, 3);
        float hem = smoothstepf(0.80f, 1.0f, lv);

        float r = 0.76f, g = 0.70f, b = 0.59f;
        float shade = (0.88f + 0.18f * wear) * (0.94f + 0.10f * weave) * lerpf(1.0f, 0.80f, hem);
        s.r = clampf(r * shade, 0.0f, 1.0f);
        s.g = clampf(g * shade, 0.0f, 1.0f);
        s.b = clampf(b * shade, 0.0f, 1.0f);
        s.h = 0.5f + weave * 0.24f + (slub - 0.5f) * 0.18f;
        s.rough = 0.94f;
        s.ao = clampf(lerpf(0.84f, 1.0f, 0.5f + 0.5f * weave) * lerpf(1.0f, 0.78f, hem), 0.5f, 1.0f);
        s.mask = 0.65f; // subtle linen sheen
        return s;
    }

    if (u >= 0.75f && v >= 0.5f && v < 0.75f) {
        // --- 7. DARK MOSS-PEAT PATCHWORK WAISTCOAT (fine earthy felted wool, no harsh grid) ---
        float lu = (u - 0.75f) * 4.0f;
        float lv = (v - 0.5f) * 4.0f;
        float slub = fbm(lu * 24.0f, lv * 24.0f, 3);
        float weave = 0.5f * (sinf(lu * 140.0f * 6.283185f) + sinf(lv * 140.0f * 6.283185f));
        float mottling = fbm(lu * 9.0f + 4.0f, lv * 9.0f + 2.0f, 3);

        // Deep rich charcoal-moss peat wool
        float r = 0.175f, g = 0.205f, b = 0.165f;
        float shade = (0.85f + 0.24f * mottling) * (0.96f + 0.05f * weave);
        r *= shade; g *= shade; b *= shade;

        // Visible hand-stitched brown-peat patch on front panel
        float patch_m = (lu > 0.58f && lu < 0.84f && lv > 0.52f && lv < 0.78f) ? 1.0f : 0.0f;
        float edge_x = fminf(fabsf(lu - 0.58f), fabsf(lu - 0.84f));
        float edge_y = fminf(fabsf(lv - 0.52f), fabsf(lv - 0.78f));
        float border = ((lu > 0.56f && lu < 0.86f && lv > 0.50f && lv < 0.80f) && (edge_x < 0.014f || edge_y < 0.014f)) ? 1.0f : 0.0f;
        float whip = border * smoothstepf(0.45f, 0.80f, sinf((lu + lv) * 95.0f * 6.283185f));
        r = lerpf(r, 0.25f * shade, patch_m);
        g = lerpf(g, 0.20f * shade, patch_m);
        b = lerpf(b, 0.155f * shade, patch_m);
        r = lerpf(r, 0.62f, whip * 0.72f);
        g = lerpf(g, 0.56f, whip * 0.72f);
        b = lerpf(b, 0.45f, whip * 0.72f);

        s.r = clampf(r, 0.0f, 1.0f);
        s.g = clampf(g, 0.0f, 1.0f);
        s.b = clampf(b, 0.0f, 1.0f);
        s.h = 0.5f + weave * 0.14f + (slub - 0.5f) * 0.20f + patch_m * 0.14f + whip * 0.28f;
        s.rough = 0.96f;
        s.ao = clampf(lerpf(0.82f, 1.0f, mottling), 0.55f, 1.0f);
        s.mask = 0.75f;
        return s;
    }

    if (u >= 0.5f && u < 0.75f && v >= 0.75f) {
        // --- 8. EMBOSSED CELTIC LEATHER SATCHEL (left 78%) & GRIMOIRE PAGES (right 22%) ---
        float lu = (u - 0.5f) * 4.0f;
        float lv = (v - 0.75f) * 4.0f;
        if (lu < 0.78f) {
            float xu = lu / 0.78f;
            float pebble = fbm(xu * 68.0f, lv * 68.0f, 3);
            float wear = fbm(xu * 9.0f, lv * 9.0f, 3);
            // Embossed Celtic knotwork / scrollwork inside border
            float border_m = smoothstepf(0.06f, 0.12f, xu) * smoothstepf(0.94f, 0.88f, xu) *
                             smoothstepf(0.06f, 0.12f, lv) * smoothstepf(0.94f, 0.88f, lv);
            float ku = xu * 14.0f, kv = lv * 14.0f;
            float knot = sinf(ku + sinf(kv) * 1.7f) * cosf(kv - sinf(ku) * 1.7f) * border_m;
            float ridge = smoothstepf(0.15f, 0.65f, fabsf(knot));
            // Saddle-stitch border
            float edge = fminf(fminf(fabsf(xu - 0.05f), fabsf(xu - 0.95f)), fminf(fabsf(lv - 0.05f), fabsf(lv - 0.95f)));
            float stitch = (edge < 0.012f) ? smoothstepf(0.3f, 0.8f, sinf((xu + lv) * 90.0f * 6.283185f)) : 0.0f;

            float r = 0.25f, g = 0.165f, b = 0.115f;
            float shade = (0.82f + 0.30f * wear) * (0.90f + 0.18f * pebble) * (1.0f + ridge * 0.24f);
            r = lerpf(r * shade, 0.44f, stitch * 0.65f);
            g = lerpf(g * shade, 0.34f, stitch * 0.65f);
            b = lerpf(b * shade, 0.24f, stitch * 0.65f);
            s.r = clampf(r, 0.0f, 1.0f);
            s.g = clampf(g, 0.0f, 1.0f);
            s.b = clampf(b, 0.0f, 1.0f);
            s.h = 0.5f + (pebble - 0.5f) * 0.18f + ridge * 0.38f + stitch * 0.25f;
            s.rough = lerpf(0.78f, 0.52f, ridge * 0.6f);
            s.ao = clampf(lerpf(0.74f, 1.0f, 0.5f + 0.5f * knot), 0.5f, 1.0f);
            s.mask = 0.0f;
        } else {
            // Stacked cream parchment grimoire book pages
            float xu = (lu - 0.78f) / 0.22f;
            float pages = 0.5f + 0.5f * sinf(xu * 38.0f * 6.283185f);
            float age = fbm(xu * 12.0f, lv * 16.0f, 3);
            float shade = lerpf(0.76f, 1.02f, pages) * (0.90f + 0.16f * age);
            s.r = clampf(0.84f * shade, 0.0f, 1.0f);
            s.g = clampf(0.78f * shade, 0.0f, 1.0f);
            s.b = clampf(0.64f * shade, 0.0f, 1.0f);
            s.h = 0.5f + (pages - 0.5f) * 0.35f;
            s.rough = 0.90f;
            s.ao = lerpf(0.72f, 1.0f, pages);
            s.mask = 0.0f;
        }
        return s;
    }

    // --- 9. EARTH-BROWN CUFFED TROUSERS (top half) & WEATHERED LEATHER BOOTS (bottom half) ---
    float lu = (u - 0.75f) * 4.0f;
    float lv = (v - 0.75f) * 4.0f;
    if (lv < 0.5f) {
        float yv = lv * 2.0f;
        float twill = sinf((lu * 78.0f + yv * 32.0f) * 6.283185f);
        float wear = fbm(lu * 10.0f, yv * 10.0f, 3);
        float mud = smoothstepf(0.68f, 1.0f, yv) * fbm(lu * 18.0f, yv * 18.0f, 2);
        float r = 0.30f, g = 0.245f, b = 0.19f;
        float shade = (0.84f + 0.26f * wear) * (0.94f + 0.08f * twill) * (1.0f - mud * 0.22f);
        s.r = clampf(r * shade, 0.0f, 1.0f);
        s.g = clampf(g * shade, 0.0f, 1.0f);
        s.b = clampf(b * shade, 0.0f, 1.0f);
        s.h = 0.5f + twill * 0.18f + (wear - 0.5f) * 0.22f;
        s.rough = 0.94f;
        s.ao = clampf(lerpf(0.78f, 1.0f, wear), 0.5f, 1.0f);
        s.mask = 0.45f;
    } else {
        float yv = (lv - 0.5f) * 2.0f;
        float pebble = fbm(lu * 58.0f, yv * 58.0f, 3);
        float scuff = fbm(lu * 12.0f + 3.0f, yv * 12.0f + 7.0f, 3);
        float sole = smoothstepf(0.84f, 0.92f, yv);
        float r = lerpf(0.28f, 0.18f, sole);
        float g = lerpf(0.21f, 0.135f, sole);
        float b = lerpf(0.155f, 0.105f, sole);
        float shade = (0.82f + 0.30f * scuff) * (0.93f + 0.12f * pebble);
        s.r = clampf(r * shade, 0.0f, 1.0f);
        s.g = clampf(g * shade, 0.0f, 1.0f);
        s.b = clampf(b * shade, 0.0f, 1.0f);
        s.h = 0.5f + (pebble - 0.5f) * 0.24f + (scuff - 0.5f) * 0.22f;
        s.rough = lerpf(0.82f, 0.92f, sole);
        s.ao = clampf(lerpf(0.72f, 1.0f, scuff), 0.5f, 1.0f);
        s.mask = 0.0f;
    }
    return s;
}

int main(int argc, char **argv) {
    const char *out_dir = argc > 1 ? argv[1] : "assets/textures/heroes";
    size_t npix = (size_t)TEX_W * TEX_H;
    uint8_t *albedo = (uint8_t *)malloc(npix * 3);
    uint8_t *normal = (uint8_t *)malloc(npix * 3);
    uint8_t *rough  = (uint8_t *)malloc(npix * 3);
    float *height   = (float *)malloc(npix * sizeof(float));

    for (int y = 0; y < TEX_H; y++) {
        float v = ((float)y + 0.5f) / (float)TEX_H;
        for (int x = 0; x < TEX_W; x++) {
            float u = ((float)x + 0.5f) / (float)TEX_W;
            Sample s = eval_atlas(u, v);
            size_t idx = (size_t)y * TEX_W + x;
            albedo[idx * 3 + 0] = (uint8_t)(clampf(s.r, 0.0f, 1.0f) * 255.0f + 0.5f);
            albedo[idx * 3 + 1] = (uint8_t)(clampf(s.g, 0.0f, 1.0f) * 255.0f + 0.5f);
            albedo[idx * 3 + 2] = (uint8_t)(clampf(s.b, 0.0f, 1.0f) * 255.0f + 0.5f);
            rough[idx * 3 + 0]  = (uint8_t)(clampf(s.rough, 0.0f, 1.0f) * 255.0f + 0.5f);
            rough[idx * 3 + 1]  = (uint8_t)(clampf(s.ao, 0.0f, 1.0f) * 255.0f + 0.5f);
            rough[idx * 3 + 2]  = (uint8_t)(clampf(s.mask, 0.0f, 1.0f) * 255.0f + 0.5f);
            height[idx] = s.h;
        }
    }

    // Sobel tangent-space normal map from height field
    float strength = 3.2f;
    for (int y = 0; y < TEX_H; y++) {
        int ym = y > 0 ? y - 1 : 0;
        int yp = y + 1 < TEX_H ? y + 1 : TEX_H - 1;
        for (int x = 0; x < TEX_W; x++) {
            int xm = x > 0 ? x - 1 : 0;
            int xp = x + 1 < TEX_W ? x + 1 : TEX_W - 1;
            float hL = height[(size_t)y * TEX_W + xm];
            float hR = height[(size_t)y * TEX_W + xp];
            float hU = height[(size_t)ym * TEX_W + x];
            float hD = height[(size_t)yp * TEX_W + x];
            float dx = (hL - hR) * strength;
            float dy = (hU - hD) * strength;
            float dz = 1.0f;
            float inv = 1.0f / sqrtf(dx * dx + dy * dy + dz * dz);
            size_t idx = (size_t)y * TEX_W + x;
            normal[idx * 3 + 0] = (uint8_t)(clampf(dx * inv * 0.5f + 0.5f, 0.0f, 1.0f) * 255.0f + 0.5f);
            normal[idx * 3 + 1] = (uint8_t)(clampf(dy * inv * 0.5f + 0.5f, 0.0f, 1.0f) * 255.0f + 0.5f);
            normal[idx * 3 + 2] = (uint8_t)(clampf(dz * inv * 0.5f + 0.5f, 0.0f, 1.0f) * 255.0f + 0.5f);
        }
    }

    char path[512];
    snprintf(path, sizeof(path), "%s/youth_albedo.png", out_dir);
    save_png_rgb(path, albedo, TEX_W, TEX_H);
    snprintf(path, sizeof(path), "%s/youth_normal.png", out_dir);
    save_png_rgb(path, normal, TEX_W, TEX_H);
    snprintf(path, sizeof(path), "%s/youth_roughness.png", out_dir);
    save_png_rgb(path, rough, TEX_W, TEX_H);

    printf("Generated 2048x2048 PBR textures in %s\n", out_dir);
    free(albedo); free(normal); free(rough); free(height);
    return 0;
}
