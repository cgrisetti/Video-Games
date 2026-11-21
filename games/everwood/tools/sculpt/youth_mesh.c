// High-poly SDF Surface-Nets + Layered Sculpted Clay & Wool Youth Hero Generator.
// Outputs: assets/models/heroes/youth_boy_sculpt.bin (5 skinned surfaces bound to HeroRigBuilder's 24-bone rig)
// Compile: clang -O3 tools/sculpt/youth_mesh.c -lm -o /tmp/youth_mesh

#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

// HeroRigBuilder.Bone indices
enum {
    B_ROOT = 0, B_HIPS = 1, B_SPINE = 2, B_CHEST = 3, B_NECK = 4, B_HEAD = 5, B_JAW_BEARD = 6,
    B_CLAVICLE_L = 7, B_UPPER_ARM_L = 8, B_FOREARM_L = 9, B_HAND_L = 10,
    B_CLAVICLE_R = 11, B_UPPER_ARM_R = 12, B_FOREARM_R = 13, B_HAND_R = 14,
    B_THIGH_L = 15, B_SHIN_L = 16, B_FOOT_L = 17, B_THIGH_R = 18, B_SHIN_R = 19, B_FOOT_R = 20,
    B_CLOAK_01 = 21, B_CLOAK_02 = 22, B_CLOAK_03 = 23
};

// HeroMeshAtelier material IDs (stored in COLOR.b for test compatibility & shader masks)
#define MAT_COAT      0.02f
#define MAT_BREECHES  0.08f
#define MAT_TUNIC     0.14f
#define MAT_TABARD    0.20f
#define MAT_LINEN     0.26f
#define MAT_ROPE      0.30f
#define MAT_TIMBER    0.35f
#define MAT_BARK      0.40f
#define MAT_LEATHER   0.44f
#define MAT_BOOT      0.48f
#define MAT_BRASS     0.62f
#define MAT_SKIN      0.73f
#define MAT_FACE      0.77f
#define MAT_LIP       0.785f
#define MAT_HAIR      0.86f
#define MAT_SCLERA    0.90f
#define MAT_IRIS      0.94f
#define MAT_EYE       0.98f

#define YOUTH_HEAD_SCALE 1.18f
#define YOUTH_EXT_SCALE  1.22f

typedef struct { float x, y, z; } V3;
static V3 v3(float x, float y, float z) { V3 r = {x, y, z}; return r; }
static V3 vadd(V3 a, V3 b) { return v3(a.x + b.x, a.y + b.y, a.z + b.z); }
static V3 vsub(V3 a, V3 b) { return v3(a.x - b.x, a.y - b.y, a.z - b.z); }
static V3 vmul(V3 a, float s) { return v3(a.x * s, a.y * s, a.z * s); }
static float vdot(V3 a, V3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static V3 vcross(V3 a, V3 b) { return v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
static float vlen(V3 a) { return sqrtf(vdot(a, a)); }
static V3 vnorm(V3 a) { float l = vlen(a); return l > 1e-6f ? vmul(a, 1.0f / l) : v3(0, 1, 0); }
static V3 vlerp(V3 a, V3 b, float t) { return vadd(vmul(a, 1.0f - t), vmul(b, t)); }
static float clampf(float x, float a, float b) { return x < a ? a : (x > b ? b : x); }
static float lerpf(float a, float b, float t) { return a + (b - a) * t; }
static float smoothstepf(float e0, float e1, float x) {
    float t = clampf((x - e0) / (e1 - e0), 0.0f, 1.0f);
    return t * t * (3.0f - 2.0f * t);
}

// --- Dynamic Mesh Builder ---
typedef struct {
    int b[4];
    float w[4];
} SkinW;

static SkinW sw1(int b0) { SkinW s = {{b0, 0, 0, 0}, {1, 0, 0, 0}}; return s; }
static SkinW sw2(int b0, float w0, int b1, float w1) {
    float t = w0 + w1; if (t < 1e-6f) t = 1.0f;
    SkinW s = {{b0, b1, 0, 0}, {w0 / t, w1 / t, 0, 0}};
    return s;
}
static SkinW sw3(int b0, float w0, int b1, float w1, int b2, float w2) {
    float t = w0 + w1 + w2; if (t < 1e-6f) t = 1.0f;
    SkinW s = {{b0, b1, b2, 0}, {w0 / t, w1 / t, w2 / t, 0}};
    return s;
}

typedef struct {
    V3 pos, norm;
    float u1, v1, u2, v2;
    float r, g, b, a;
    SkinW skin;
} Vert;

typedef struct {
    Vert *v;
    uint32_t vn, vcap;
    uint32_t *idx;
    uint32_t in, icap;
    int warp_mode; // 0=none, 1=head, 2=boot_L, 3=boot_R, 4=hand_L, 5=hand_R
} Surf;

static void surf_init(Surf *s) { memset(s, 0, sizeof(*s)); }
static void surf_free(Surf *s) { free(s->v); free(s->idx); memset(s, 0, sizeof(*s)); }

static V3 apply_warp(V3 p, int mode) {
    if (mode == 0) return p;
    V3 piv = v3(0, 0, 0);
    float k = 1.0f;
    if (mode == 1) { piv = v3(0.0f, 1.52f, -0.01f); k = YOUTH_HEAD_SCALE; }
    else if (mode == 2) { piv = v3(-0.122f, 0.0f, 0.03f); k = YOUTH_EXT_SCALE; }
    else if (mode == 3) { piv = v3(0.122f, 0.0f, 0.03f); k = YOUTH_EXT_SCALE; }
    else if (mode == 4) { piv = v3(-0.30f, 0.83f, -0.01f); k = YOUTH_EXT_SCALE; }
    else if (mode == 5) { piv = v3(0.30f, 0.83f, -0.01f); k = YOUTH_EXT_SCALE; }
    return vadd(piv, vmul(vsub(p, piv), k));
}

static uint32_t surf_add_v(Surf *s, V3 p, V3 n, float u1, float v1, float u2, float v2,
                           float ao, float g, float mat, SkinW skin) {
    if (s->vn >= s->vcap) {
        s->vcap = s->vcap ? s->vcap * 2 : 4096;
        s->v = (Vert *)realloc(s->v, s->vcap * sizeof(Vert));
    }
    Vert vt;
    vt.pos = apply_warp(p, s->warp_mode);
    vt.norm = vnorm(n);
    vt.u1 = u1; vt.v1 = v1;
    vt.u2 = u2; vt.v2 = v2;
    vt.r = ao; vt.g = g; vt.b = mat; vt.a = 0.0f;
    vt.skin = skin;
    s->v[s->vn] = vt;
    return s->vn++;
}

static void surf_tri(Surf *s, uint32_t a, uint32_t b, uint32_t c) {
    if (s->in + 3 > s->icap) {
        s->icap = s->icap ? s->icap * 2 : 8192;
        s->idx = (uint32_t *)realloc(s->idx, s->icap * sizeof(uint32_t));
    }
    s->idx[s->in++] = a;
    s->idx[s->in++] = b;
    s->idx[s->in++] = c;
}

// Emits a triangle oriented outward in Godot CW winding (cross(ac, ab) aligned with expected outward normal).
static void surf_tri_out(Surf *s, uint32_t a, uint32_t b, uint32_t c) {
    V3 ab = vsub(s->v[b].pos, s->v[a].pos);
    V3 ac = vsub(s->v[c].pos, s->v[a].pos);
    V3 fn = vcross(ac, ab);
    V3 navg = vadd(vadd(s->v[a].norm, s->v[b].norm), s->v[c].norm);
    if (vdot(fn, navg) >= 0.0f) surf_tri(s, a, b, c);
    else surf_tri(s, a, c, b);
}

static void surf_quad_out(Surf *s, uint32_t a, uint32_t b, uint32_t c, uint32_t d) {
    surf_tri_out(s, a, b, c);
    surf_tri_out(s, a, c, d);
}

static void surf_quad(Surf *s, uint32_t a, uint32_t b, uint32_t c, uint32_t d) {
    surf_tri(s, a, b, c);
    surf_tri(s, a, c, d);
}

static void surf_recompute_normals_range(Surf *s, uint32_t vstart, uint32_t istart) {
    for (uint32_t i = vstart; i < s->vn; i++) s->v[i].norm = v3(0, 0, 0);
    for (uint32_t i = istart; i + 2 < s->in; i += 3) {
        uint32_t ia = s->idx[i], ib = s->idx[i + 1], ic = s->idx[i + 2];
        V3 ab = vsub(s->v[ib].pos, s->v[ia].pos);
        V3 ac = vsub(s->v[ic].pos, s->v[ia].pos);
        // Godot front-face winding is CW (so cross(ac, ab) points outward)
        V3 fn = vcross(ac, ab);
        s->v[ia].norm = vadd(s->v[ia].norm, fn);
        s->v[ib].norm = vadd(s->v[ib].norm, fn);
        s->v[ic].norm = vadd(s->v[ic].norm, fn);
    }
    for (uint32_t i = vstart; i < s->vn; i++) s->v[i].norm = vnorm(s->v[i].norm);
}

// --- SDF Primitives for Sculpted Laika Clay Head ---
static float smin(float a, float b, float k) {
    float h = fmaxf(k - fabsf(a - b), 0.0f) / k;
    return fminf(a, b) - h * h * k * 0.25f;
}
static float smax(float a, float b, float k) {
    return -smin(-a, -b, k);
}
static float sd_ellipsoid(V3 p, V3 c, V3 r) {
    V3 q = vsub(p, c);
    V3 k0v = v3(q.x / r.x, q.y / r.y, q.z / r.z);
    V3 k1v = v3(q.x / (r.x * r.x), q.y / (r.y * r.y), q.z / (r.z * r.z));
    float k0 = vlen(k0v);
    float k1 = vlen(k1v);
    return (k0 < 1e-6f) ? -fminf(r.x, fminf(r.y, r.z)) : k0 * (k0 - 1.0f) / k1;
}
static float sd_capsule(V3 p, V3 a, V3 b, float r) {
    V3 pa = vsub(p, a), ba = vsub(b, a);
    float h = clampf(vdot(pa, ba) / fmaxf(vdot(ba, ba), 1e-6f), 0.0f, 1.0f);
    return vlen(vsub(pa, vmul(ba, h))) - r;
}

// Analytical 3D SDF of the youth boy's clay head, face, ears & upper neck (unwarped model space).
// Classic appealing Laika stop-motion boy proportions: slim oval-heart face (~1.45:1 height-to-face-width),
// smooth clean orbital sockets (no puffy bags), refined slightly upturned boyish nose, gentle warm smile,
// tapered jawline & rounded chin overhanging a slender neck, and sculpted cupped ears.
static float head_sdf(V3 p) {
    V3 ps = v3(fabsf(p.x), p.y, p.z);

    // 1. Slim, tall oval cranium & smooth forehead
    float cranium = sd_ellipsoid(p, v3(0.0f, 1.662f, 0.008f), v3(0.110f, 0.122f, 0.126f));
    float d = cranium;

    // 2. Slim, appealing upper facial mask & soft youthful cheeks
    float face_mid = sd_ellipsoid(p, v3(0.0f, 1.592f, -0.020f), v3(0.105f, 0.092f, 0.112f));
    d = smin(d, face_mid, 0.030f);
    // Gentle soft malar cheekbone plane (smooth & youthful, never puffy or gaunt)
    float malar = sd_ellipsoid(ps, v3(0.044f, 1.572f, -0.096f), v3(0.040f, 0.026f, 0.030f));
    d = smin(d, malar, 0.026f);

    // 3. Graceful tapered mandibular jaw + sweet refined boyish chin overhanging the neck
    float jaw = sd_ellipsoid(p, v3(0.0f, 1.546f, -0.018f), v3(0.071f, 0.042f, 0.088f));
    d = smin(d, jaw, 0.028f);
    // Subtle defined chin boss (well-proportioned below the raised mouth at y=1.546!)
    float chin = sd_ellipsoid(p, v3(0.0f, 1.515f, -0.092f), v3(0.025f, 0.016f, 0.024f));
    d = smin(d, chin, 0.022f);

    // 4. Soft brow plane & clean shallow almond orbital recess (gentle youthful upward outer tilt)
    float brow_l = sd_capsule(ps, v3(0.011f, 1.630f, -0.119f), v3(0.068f, 1.627f, -0.100f), 0.011f);
    d = smin(d, brow_l, 0.018f);
    // Clean almond eye opening
    float socket = sd_ellipsoid(ps, v3(0.038f, 1.602f, -0.122f), v3(0.024f, 0.0170f, 0.019f));
    d = smax(d, -socket, 0.012f);
    // Smooth sculpted upper eyelid arch (medial corner slightly lower than lateral for alert, appealing gaze)
    float ulid = sd_capsule(ps, v3(0.018f, 1.603f, -0.118f), v3(0.059f, 1.606f, -0.108f), 0.0045f);
    float ulid_mid = sd_ellipsoid(ps, v3(0.038f, 1.613f, -0.120f), v3(0.019f, 0.0046f, 0.0075f));
    d = smin(d, smin(ulid, ulid_mid, 0.006f), 0.009f);

    // 5. Human-accurate boyish nose: slender bridge, neat sculpted tip, columella & delicate alar wings
    float bridge = sd_capsule(p, v3(0.0f, 1.618f, -0.117f), v3(0.0f, 1.578f, -0.137f), 0.0076f);
    float tip = sd_ellipsoid(p, v3(0.0f, 1.576f, -0.141f), v3(0.0094f, 0.0075f, 0.0098f));
    float alar = sd_ellipsoid(ps, v3(0.0086f, 1.572f, -0.132f), v3(0.0058f, 0.0044f, 0.0058f));
    float nose = smin(smin(bridge, tip, 0.007f), alar, 0.005f);
    d = smin(d, nose, 0.010f);
    // Subtle philtrum dimple descending from nasal septum (1.568) to Cupid's bow (1.552)
    float philtrum = sd_capsule(p, v3(0.0f, 1.566f, -0.124f), v3(0.0f, 1.554f, -0.123f), 0.0042f);
    d = smax(d, -philtrum, 0.005f);

    // 6. Anatomically placed, sculpted warm boyish lips (mouth at y=1.546: 1/3 down from nose to chin!)
    // Upper lip with subtle Cupid's bow arch & center tubercle
    float ulip_l = sd_ellipsoid(ps, v3(0.0085f, 1.5495f, -0.114f), v3(0.0155f, 0.0042f, 0.0085f));
    float ulip_c = sd_ellipsoid(p,  v3(0.0000f, 1.5482f, -0.116f), v3(0.0070f, 0.0040f, 0.0080f));
    // Fuller, softly rounded lower lip pillow catching warm key light
    float llip   = sd_ellipsoid(p,  v3(0.0000f, 1.5405f, -0.113f), v3(0.0185f, 0.0052f, 0.0095f));
    float lips = smin(smin(ulip_l, ulip_c, 0.004f), llip, 0.004f);
    d = smin(d, lips, 0.008f);
    // Clean, graceful upturned closed smile line with subtle corner dimples (width aligned to inner irises)
    float smile_y = 1.5450f + 0.0042f * powf(clampf(ps.x / 0.022f, 0.0f, 1.0f), 2.0f);
    float seam = sd_ellipsoid(v3(ps.x, p.y - smile_y, p.z + 0.123f), v3(0.0f, 0.0f, 0.0f), v3(0.0215f, 0.0014f, 0.0050f));
    d = smax(d, -seam, 0.0022f);
    // Subtle labiomental hollow neatly separating lower lip from chin boss
    float labio = sd_ellipsoid(p, v3(0.0f, 1.531f, -0.116f), v3(0.016f, 0.0045f, 0.0065f));
    d = smax(d, -labio, 0.007f);

    // 7. Boyish sculpted cupped ears (matching the turnaround sheet's visible ears, front helix at z=-0.024)
    float ear_body = sd_ellipsoid(ps, v3(0.123f, 1.594f, -0.009f), v3(0.019f, 0.032f, 0.023f));
    float ear_bowl = sd_ellipsoid(ps, v3(0.133f, 1.594f, -0.015f), v3(0.011f, 0.020f, 0.012f));
    float ear = smax(ear_body, -ear_bowl, 0.005f);
    d = smin(d, ear, 0.008f);

    // 8. Slender boyish neck cylinder tucked cleanly behind the overhanging chin
    float neck = sd_capsule(p, v3(0.0f, 1.445f, 0.006f), v3(0.0f, 1.535f, 0.002f), 0.041f);
    d = smin(d, neck, 0.012f);

    return d;
}

static V3 head_grad(V3 p) {
    const float e = 0.0015f;
    float gx = head_sdf(v3(p.x + e, p.y, p.z)) - head_sdf(v3(p.x - e, p.y, p.z));
    float gy = head_sdf(v3(p.x, p.y + e, p.z)) - head_sdf(v3(p.x, p.y - e, p.z));
    float gz = head_sdf(v3(p.x, p.y, p.z + e)) - head_sdf(v3(p.x, p.y, p.z - e));
    return vnorm(v3(gx, gy, gz));
}

// 3D Surface Nets extraction for the sculpted clay head!
// Produces a watertight, quad-dominant smooth mesh with analytical SDF normals.
static void build_sdf_head(Surf *s) {
    const int NX = 76, NY = 92, NZ = 76;
    const V3 bmin = v3(-0.175f, 1.455f, -0.185f);
    const V3 bmax = v3( 0.175f, 1.795f,  0.185f);
    float dx = (bmax.x - bmin.x) / (NX - 1);
    float dy = (bmax.y - bmin.y) / (NY - 1);
    float dz = (bmax.z - bmin.z) / (NZ - 1);

    float *grid = (float *)malloc((size_t)NX * NY * NZ * sizeof(float));
    for (int z = 0; z < NZ; z++) {
        float pz = bmin.z + z * dz;
        for (int y = 0; y < NY; y++) {
            float py = bmin.y + y * dy;
            for (int x = 0; x < NX; x++) {
                float px = bmin.x + x * dx;
                grid[((size_t)z * NY + y) * NX + x] = head_sdf(v3(px, py, pz));
            }
        }
    }

    int *cell_vid = (int *)malloc((size_t)(NX - 1) * (NY - 1) * (NZ - 1) * sizeof(int));
    memset(cell_vid, -1, (size_t)(NX - 1) * (NY - 1) * (NZ - 1) * sizeof(int));

    static const int ec[12][2] = {
        {0,1},{2,3},{4,5},{6,7}, {0,2},{1,3},{4,6},{5,7}, {0,4},{1,5},{2,6},{3,7}
    };
    static const int co[8][3] = {
        {0,0,0},{1,0,0},{0,1,0},{1,1,0}, {0,0,1},{1,0,1},{0,1,1},{1,1,1}
    };

    V3 *raw_pts = NULL;
    uint32_t pn = 0, pcap = 0;

    for (int z = 0; z < NZ - 1; z++) {
        for (int y = 0; y < NY - 1; y++) {
            for (int x = 0; x < NX - 1; x++) {
                float val[8];
                int mask = 0;
                for (int c = 0; c < 8; c++) {
                    val[c] = grid[((size_t)(z + co[c][2]) * NY + (y + co[c][1])) * NX + (x + co[c][0])];
                    if (val[c] < 0.0f) mask |= (1 << c);
                }
                if (mask == 0 || mask == 255) continue;
                V3 sum = v3(0, 0, 0);
                int cnt = 0;
                for (int e = 0; e < 12; e++) {
                    int a = ec[e][0], b = ec[e][1];
                    if ((val[a] < 0.0f) != (val[b] < 0.0f)) {
                        float t = val[a] / (val[a] - val[b]);
                        V3 pa = v3(bmin.x + (x + co[a][0]) * dx, bmin.y + (y + co[a][1]) * dy, bmin.z + (z + co[a][2]) * dz);
                        V3 pb = v3(bmin.x + (x + co[b][0]) * dx, bmin.y + (y + co[b][1]) * dy, bmin.z + (z + co[b][2]) * dz);
                        sum = vadd(sum, vlerp(pa, pb, t));
                        cnt++;
                    }
                }
                if (cnt == 0) continue;
                V3 p = vmul(sum, 1.0f / (float)cnt);
                // Project once onto exact zero isosurface via Newton step
                float sd = head_sdf(p);
                V3 gr = head_grad(p);
                p = vsub(p, vmul(gr, sd));
                if (pn >= pcap) {
                    pcap = pcap ? pcap * 2 : 8192;
                    raw_pts = (V3 *)realloc(raw_pts, pcap * sizeof(V3));
                }
                cell_vid[((size_t)z * (NY - 1) + y) * (NX - 1) + x] = (int)pn;
                raw_pts[pn++] = p;
            }
        }
    }

    // Emit quads across sign-changing interior grid edges
    uint32_t *quads = NULL;
    uint32_t qn = 0, qcap = 0;
    #define PUSH_QUAD(a,b,c,d) do { \
        if (qn * 4 + 4 > qcap) { qcap = qcap ? qcap * 2 : 16384; quads = (uint32_t *)realloc(quads, qcap * sizeof(uint32_t)); } \
        quads[qn * 4 + 0] = (a); quads[qn * 4 + 1] = (b); quads[qn * 4 + 2] = (c); quads[qn * 4 + 3] = (d); qn++; \
    } while(0)

    #define CID(cx,cy,cz) cell_vid[((size_t)(cz) * (NY - 1) + (cy)) * (NX - 1) + (cx)]

    for (int z = 1; z < NZ - 1; z++) {
        for (int y = 1; y < NY - 1; y++) {
            for (int x = 1; x < NX - 1; x++) {
                float v0 = grid[((size_t)z * NY + y) * NX + x];
                // +X edge
                if (x + 1 < NX - 1) {
                    float v1 = grid[((size_t)z * NY + y) * NX + (x + 1)];
                    if ((v0 < 0.0f) != (v1 < 0.0f)) {
                        int a = CID(x, y - 1, z - 1), b = CID(x, y, z - 1), c = CID(x, y, z), d = CID(x, y - 1, z);
                        if (a >= 0 && b >= 0 && c >= 0 && d >= 0) {
                            if (v0 < 0.0f) PUSH_QUAD(a, d, c, b); else PUSH_QUAD(a, b, c, d);
                        }
                    }
                }
                // +Y edge
                if (y + 1 < NY - 1) {
                    float v1 = grid[((size_t)z * NY + (y + 1)) * NX + x];
                    if ((v0 < 0.0f) != (v1 < 0.0f)) {
                        int a = CID(x - 1, y, z - 1), b = CID(x, y, z - 1), c = CID(x, y, z), d = CID(x - 1, y, z);
                        if (a >= 0 && b >= 0 && c >= 0 && d >= 0) {
                            if (v0 < 0.0f) PUSH_QUAD(a, b, c, d); else PUSH_QUAD(a, d, c, b);
                        }
                    }
                }
                // +Z edge
                if (z + 1 < NZ - 1) {
                    float v1 = grid[((size_t)(z + 1) * NY + y) * NX + x];
                    if ((v0 < 0.0f) != (v1 < 0.0f)) {
                        int a = CID(x - 1, y - 1, z), b = CID(x, y - 1, z), c = CID(x, y, z), d = CID(x - 1, y, z);
                        if (a >= 0 && b >= 0 && c >= 0 && d >= 0) {
                            if (v0 < 0.0f) PUSH_QUAD(a, d, c, b); else PUSH_QUAD(a, b, c, d);
                        }
                    }
                }
            }
        }
    }
    #undef CID
    #undef PUSH_QUAD

    // 2 passes of Taubin smoothing (lambda=+0.45, mu=-0.47) to eliminate any voxel grid ripple without shrinking
    V3 *acc = (V3 *)malloc(pn * sizeof(V3));
    int *deg = (int *)malloc(pn * sizeof(int));
    float weights[4] = {0.45f, -0.47f, 0.35f, -0.36f};
    for (int pass = 0; pass < 4; pass++) {
        memset(acc, 0, pn * sizeof(V3));
        memset(deg, 0, pn * sizeof(int));
        for (uint32_t q = 0; q < qn; q++) {
            uint32_t *qv = &quads[q * 4];
            for (int k = 0; k < 4; k++) {
                uint32_t a = qv[k], b = qv[(k + 1) & 3];
                acc[a] = vadd(acc[a], raw_pts[b]); deg[a]++;
                acc[b] = vadd(acc[b], raw_pts[a]); deg[b]++;
            }
        }
        float lam = weights[pass];
        for (uint32_t i = 0; i < pn; i++) {
            if (deg[i] > 0) {
                V3 avg = vmul(acc[i], 1.0f / (float)deg[i]);
                raw_pts[i] = vadd(raw_pts[i], vmul(vsub(avg, raw_pts[i]), lam));
            }
        }
    }
    free(acc); free(deg);

    // Emit vertices with analytical SDF normals + cylindrical-spherical UV mapping onto Atlas Tile (0,0) [0..0.5, 0..0.5]
    uint32_t vbase = s->vn;
    for (uint32_t i = 0; i < pn; i++) {
        V3 p = raw_pts[i];
        V3 n = head_grad(p);
        // Cylindrical front-centered UV: front (-Z) maps to lu=0.5, back (+Z) wraps to 0/1
        float ang = atan2f(p.x, -p.z); // -PI..+PI, 0 at front (-Z)
        float lu = clampf(0.5f + ang / (2.0f * (float)M_PI), 0.004f, 0.996f);
        float lv = clampf((p.y - 1.455f) / (1.785f - 1.455f), 0.004f, 0.996f);
        float u1 = lu * 0.5f;
        float v1 = lv * 0.5f;
        // Gentle clean luminous clay AO (no bruised/muddy darkening on facial planes!)
        float sd_out = head_sdf(vadd(p, vmul(n, 0.014f)));
        float ao = clampf(0.86f + 0.14f * (sd_out / 0.014f), 0.84f, 1.0f);
        // Neck-to-head skin weight blend
        float neck_t = smoothstepf(1.465f, 1.505f, p.y);
        SkinW sk = (neck_t >= 0.99f) ? sw1(B_HEAD) : sw2(B_NECK, 1.0f - neck_t, B_HEAD, neck_t);
        surf_add_v(s, p, n, u1, v1, p.y, 0.0f, ao, 0.0f, MAT_FACE, sk);
    }

    for (uint32_t q = 0; q < qn; q++) {
        uint32_t a = vbase + quads[q * 4 + 0];
        uint32_t b = vbase + quads[q * 4 + 1];
        uint32_t c = vbase + quads[q * 4 + 2];
        uint32_t d = vbase + quads[q * 4 + 3];
        // Check winding against analytical normal so every triangle faces outward in Godot CW
        V3 ab = vsub(s->v[b].pos, s->v[a].pos);
        V3 ac = vsub(s->v[c].pos, s->v[a].pos);
        V3 fn = vcross(ac, ab);
        if (vdot(fn, s->v[a].norm) >= 0.0f) {
            surf_quad(s, a, b, c, d);
        } else {
            surf_quad(s, a, d, c, b);
        }
    }

    free(grid); free(cell_vid); free(raw_pts); free(quads);
}

// --- Parametric Loft / Sphere Helpers ---
static void add_uv_sphere(Surf *s, V3 center, V3 rad, int segs, int rings,
                          float u0, float u1, float v0, float v1,
                          float ao, float g, float mat, SkinW skin, int polar_front) {
    uint32_t base = s->vn;
    for (int iy = 0; iy <= rings; iy++) {
        float tv = (float)iy / (float)rings;
        float phi = tv * (float)M_PI;
        float sp = sinf(phi), cp = cosf(phi);
        for (int ix = 0; ix <= segs; ix++) {
            float tu = (float)ix / (float)segs;
            float th = tu * 2.0f * (float)M_PI;
            V3 dir = v3(sinf(th) * sp, cp, -cosf(th) * sp);
            V3 p = vadd(center, v3(dir.x * rad.x, dir.y * rad.y, dir.z * rad.z));
            V3 n = vnorm(v3(dir.x / rad.x, dir.y / rad.y, dir.z / rad.z));
            float uu, vv;
            if (polar_front) {
                // Project front (-Z) hemisphere cleanly onto the eye iris texture tile
                float fx = clampf(dir.x * 0.56f + 0.5f, 0.02f, 0.98f);
                float fy = clampf(-dir.y * 0.56f + 0.5f, 0.02f, 0.98f);
                uu = lerpf(u0, u1, fx);
                vv = lerpf(v0, v1, fy);
            } else {
                uu = lerpf(u0, u1, tu);
                vv = lerpf(v0, v1, tv);
            }
            surf_add_v(s, p, n, uu, vv, p.y, tv, ao, g, mat, skin);
        }
    }
    for (int iy = 0; iy < rings; iy++) {
        for (int ix = 0; ix < segs; ix++) {
            uint32_t a = base + iy * (segs + 1) + ix;
            uint32_t b = a + 1;
            uint32_t c = a + (segs + 1);
            uint32_t d = c + 1;
            surf_tri(s, a, c, b);
            surf_tri(s, b, c, d);
        }
    }
}

// Curved S-swept clay hair lock (4-station Catmull/Bezier with carved lengthwise ridge profile)
static void add_clay_hair_lock(Surf *s, V3 p0, V3 p1, V3 p2, float w0, float w1, float w2, float thick_ratio) {
    const int steps = 10;
    const int sides = 10;
    V3 chord = vnorm(vsub(p2, p0));
    V3 outward = vnorm(vsub(p1, v3(0.0f, 1.63f, 0.01f)));
    V3 across = vcross(outward, chord);
    if (vlen(across) < 0.15f) across = v3(1, 0, 0);
    across = vnorm(across);

    uint32_t vstart = s->vn, istart = s->in;
    for (int i = 0; i <= steps; i++) {
        float t = (float)i / (float)steps;
        float it = 1.0f - t;
        V3 c = vadd(vadd(vmul(p0, it * it), vmul(p1, 2.0f * it * t)), vmul(p2, t * t));
        V3 tang = vnorm(vadd(vmul(vsub(p1, p0), 2.0f * it), vmul(vsub(p2, p1), 2.0f * t)));
        V3 up = vnorm(vcross(tang, across));
        V3 side = vnorm(vcross(up, tang));
        float w = (t < 0.5f) ? lerpf(w0, w1, t * 2.0f) : lerpf(w1, w2, (t - 0.5f) * 2.0f);
        float d = w * thick_ratio;
        float ao = lerpf(0.56f, 0.98f, smoothstepf(0.0f, 0.75f, t));
        for (int j = 0; j <= sides; j++) {
            float u = (float)j / (float)sides;
            float th = u * 2.0f * (float)M_PI;
            // Subtle hand-carved clay ridge modulation along the cross-section
            float ridge = 1.0f + 0.08f * cosf(th * 3.0f);
            float sx = cosf(th) * w * ridge;
            float sy = sinf(th) * d * ridge;
            V3 p = vadd(c, vadd(vmul(side, sx), vmul(up, sy)));
            V3 n = vnorm(vadd(vmul(side, cosf(th) / fmaxf(w, 0.001f)), vmul(up, sinf(th) / fmaxf(d, 0.001f))));
            // Map onto Hair Atlas Tile [0.505..0.995, 0.005..0.245]
            float u1 = lerpf(0.508f, 0.992f, u);
            float v1 = lerpf(0.008f, 0.242f, t);
            surf_add_v(s, p, n, u1, v1, p.y, t, ao, 0.12f * t, MAT_HAIR, sw1(B_HEAD));
        }
    }
    for (int i = 0; i < steps; i++) {
        for (int j = 0; j < sides; j++) {
            uint32_t a = vstart + i * (sides + 1) + j;
            uint32_t b = a + 1;
            uint32_t c = a + (sides + 1);
            uint32_t d = c + 1;
            surf_quad_out(s, a, b, d, c);
        }
    }
    // Cap tip
    uint32_t tip_v = surf_add_v(s, p2, chord, 0.75f, 0.24f, p2.y, 1.0f, 0.98f, 0.18f, MAT_HAIR, sw1(B_HEAD));
    uint32_t last_ring = vstart + steps * (sides + 1);
    for (int j = 0; j < sides; j++) {
        surf_tri_out(s, last_ring + j, last_ring + j + 1, tip_v);
    }
    surf_recompute_normals_range(s, vstart, istart);
}

// Generic vertical/path loft with UV mapping into an atlas tile
typedef struct {
    V3 c;
    float w, d;
    float ao, g;
    float mat;
    SkinW skin;
} LoftRing;

static void add_loft(Surf *s, const LoftRing *rings, int nrings, int sides, float super_n,
                     float u0, float u1, float v0, float v1,
                     float fold_amp, float fold_freq, int cap_start, int cap_end) {
    uint32_t vstart = s->vn, istart = s->in;
    for (int i = 0; i < nrings; i++) {
        float tv = nrings > 1 ? (float)i / (float)(nrings - 1) : 0.0f;
        const LoftRing *r = &rings[i];
        for (int j = 0; j <= sides; j++) {
            float tu = (float)j / (float)sides;
            float th = tu * 2.0f * (float)M_PI;
            float ct = cosf(th), st = sinf(th);
            float sx = (ct >= 0 ? 1.0f : -1.0f) * powf(fabsf(ct), 2.0f / super_n);
            float sz = (st >= 0 ? 1.0f : -1.0f) * powf(fabsf(st), 2.0f / super_n);
            float fold = 1.0f + fold_amp * sinf(th * fold_freq + tv * 2.5f) * smoothstepf(0.15f, 0.9f, tv);
            V3 p = v3(r->c.x + sx * r->w * fold, r->c.y, r->c.z - sz * r->d * fold);
            V3 n = vnorm(v3(sx / fmaxf(r->w, 0.001f), 0.0f, -sz / fmaxf(r->d, 0.001f)));
            surf_add_v(s, p, n, lerpf(u0, u1, tu), lerpf(v0, v1, tv), p.y, tv, r->ao, r->g, r->mat, r->skin);
        }
    }
    for (int i = 0; i < nrings - 1; i++) {
        for (int j = 0; j < sides; j++) {
            uint32_t a = vstart + i * (sides + 1) + j;
            uint32_t b = a + 1;
            uint32_t c = a + (sides + 1);
            uint32_t d = c + 1;
            surf_quad_out(s, a, c, d, b);
        }
    }
    if (cap_start) {
        const LoftRing *r = &rings[0];
        float dir_y = (nrings > 1 && rings[nrings - 1].c.y < rings[0].c.y) ? 1.0f : -1.0f;
        uint32_t cv = surf_add_v(s, r->c, v3(0, dir_y, 0), (u0 + u1) * 0.5f, v0, r->c.y, 0.0f, r->ao, r->g, r->mat, r->skin);
        for (int j = 0; j < sides; j++) surf_tri_out(s, vstart + j, vstart + j + 1, cv);
    }
    if (cap_end) {
        const LoftRing *r = &rings[nrings - 1];
        float dir_y = (nrings > 1 && rings[nrings - 1].c.y < rings[0].c.y) ? -1.0f : 1.0f;
        uint32_t lr = vstart + (nrings - 1) * (sides + 1);
        uint32_t cv = surf_add_v(s, r->c, v3(0, dir_y, 0), (u0 + u1) * 0.5f, v1, r->c.y, 1.0f, r->ao, r->g, r->mat, r->skin);
        for (int j = 0; j < sides; j++) surf_tri_out(s, lr + j + 1, lr + j, cv);
    }
    surf_recompute_normals_range(s, vstart, istart);
}

static SkinW torso_bones(float y) {
    if (y < 1.02f) return sw1(B_HIPS);
    if (y < 1.18f) { float t = (y - 1.02f) / 0.16f; return sw2(B_HIPS, 1.0f - t, B_SPINE, t); }
    if (y < 1.35f) { float t = (y - 1.18f) / 0.17f; return sw2(B_SPINE, 1.0f - t, B_CHEST, t); }
    return sw1(B_CHEST);
}

static SkinW shoulder_blend(V3 p, SkinW base) {
    float share = smoothstepf(0.11f, 0.21f, fabsf(p.x)) * smoothstepf(1.20f, 1.34f, p.y);
    if (share <= 0.01f) return base;
    int clav = p.x < 0.0f ? B_CLAVICLE_L : B_CLAVICLE_R;
    int uarm = p.x < 0.0f ? B_UPPER_ARM_L : B_UPPER_ARM_R;
    return sw3(base.b[0], 1.0f - share, clav, share * 0.55f, uarm, share * 0.45f);
}

// --- SURFACE 0: HEAD, EYES, EYEBROWS & 46 LAYERED CLAY HAIR LOCKS ---
static void build_surface_head(Surf *s) {
    s->warp_mode = 1; // YOUTH_HEAD_SCALE = 1.18 around HEAD_PIVOT

    // 1. SDF-sculpted organic clay head, face, ears & upper neck
    build_sdf_head(s);

    // 2. Large, soulful warm amber eyeballs seated snugly inside the clean almond eye openings
    for (float side = -1.0f; side <= 1.0f; side += 2.0f) {
        V3 ec = v3(side * 0.038f, 1.5995f, -0.1055f);
        add_uv_sphere(s, ec, v3(0.0212f, 0.0212f, 0.0212f), 22, 16,
                      0.505f, 0.745f, 0.255f, 0.495f, 1.0f, 0.0f, MAT_IRIS, sw1(B_HEAD), 1);
        // Smooth continuous dark upper lash line curving cleanly over the iris (gentle upward lateral tilt)
        V3 l0 = v3(side * 0.020f, 1.5995f, -0.1215f);
        V3 l1 = v3(side * 0.038f, 1.6095f, -0.1268f);
        V3 l2 = v3(side * 0.056f, 1.6020f, -0.1165f);
        add_clay_hair_lock(s, l0, l1, l2, 0.0020f, 0.0024f, 0.0014f, 0.70f);
        // Natural, full-width gently arched sculpted clay eyebrows sitting proud on the brow ridge
        float asym = (side > 0.0f) ? 0.0014f : 0.0f;
        V3 b0 = v3(side * 0.014f, 1.627f + asym, -0.135f);
        V3 b1 = v3(side * 0.040f, 1.632f + asym, -0.131f);
        V3 b2 = v3(side * 0.065f, 1.625f, -0.114f);
        add_clay_hair_lock(s, b0, b1, b2, 0.0064f, 0.0058f, 0.0028f, 0.56f);
    }

    // 3. Snug inner sculpted hair cap hugging the slimmer oval cranium (zero hair under jaw!)
    {
        const int nr = 8, ns = 28;
        uint32_t vstart = s->vn, istart = s->in;
        static const float ry[8] = {1.535f, 1.568f, 1.608f, 1.648f, 1.688f, 1.728f, 1.762f, 1.786f};
        static const float rw[8] = {0.094f, 0.106f, 0.114f, 0.116f, 0.112f, 0.100f, 0.076f, 0.022f};
        static const float rd[8] = {0.108f, 0.130f, 0.138f, 0.140f, 0.136f, 0.124f, 0.098f, 0.026f};
        static const float rz[8] = {0.016f, 0.014f, 0.010f, 0.008f, 0.008f, 0.012f, 0.015f, 0.015f};
        for (int i = 0; i < nr; i++) {
            float tv = (float)i / (float)(nr - 1);
            for (int j = 0; j <= ns; j++) {
                float tu = (float)j / (float)ns;
                float th = tu * 2.0f * (float)M_PI;
                float ct = cosf(th), st = sinf(th);
                V3 p = v3(ct * rw[i], ry[i], rz[i] - st * rd[i]);
                float front = smoothstepf(0.25f, 0.78f, fmaxf(0.0f, st));
                float back = smoothstepf(0.0f, 0.55f, fmaxf(0.0f, -st));
                float hl = lerpf(lerpf(1.592f, 1.690f, front), 1.535f, back);
                if (p.y < hl) {
                    float tuck = smoothstepf(hl, hl - 0.020f, p.y);
                    p.x *= (1.0f - 0.34f * tuck);
                    p.z = lerpf(p.z, p.z * 0.42f, tuck);
                }
                V3 n = vnorm(vsub(p, v3(0.0f, 1.64f, 0.01f)));
                surf_add_v(s, p, n, lerpf(0.51f, 0.99f, tu), lerpf(0.01f, 0.24f, tv),
                           p.y, tv, lerpf(0.55f, 0.85f, tv), 0.0f, MAT_HAIR, sw1(B_HEAD));
            }
        }
        for (int i = 0; i < nr - 1; i++) {
            for (int j = 0; j < ns; j++) {
                uint32_t a = vstart + i * (ns + 1) + j;
                uint32_t b = a + 1;
                uint32_t c = a + (ns + 1);
                uint32_t d = c + 1;
                surf_quad_out(s, a, c, d, b);
            }
        }
        surf_recompute_normals_range(s, vstart, istart);
    }

    // 4. 44 Layered, S-curved sculpted clay hair locks fitted snugly to the slimmer oval cranium!
    #define HL(x0,y0,z0, x1,y1,z1, x2,y2,z2, w0,w1,w2, tr) \
        add_clay_hair_lock(s, v3((x0)*0.88f, y0, (z0)*0.90f), v3((x1)*0.88f, y1, (z1)*0.90f), v3((x2)*0.88f, y2, (z2)*0.90f), w0, w1, w2, tr)
    // (a) Parted asymmetrical forehead bangs sweeping cleanly over the brow
    HL( 0.072f, 1.720f, -0.095f,  0.098f, 1.682f, -0.105f,  0.114f, 1.638f, -0.088f, 0.034f, 0.025f, 0.005f, 0.56f);
    HL( 0.048f, 1.732f, -0.108f,  0.022f, 1.690f, -0.132f, -0.004f, 1.644f, -0.136f, 0.039f, 0.028f, 0.005f, 0.56f);
    HL( 0.022f, 1.738f, -0.112f, -0.010f, 1.694f, -0.136f, -0.042f, 1.642f, -0.132f, 0.039f, 0.028f, 0.005f, 0.56f);
    HL(-0.010f, 1.736f, -0.114f, -0.046f, 1.694f, -0.128f, -0.078f, 1.648f, -0.118f, 0.037f, 0.026f, 0.005f, 0.56f);
    HL(-0.044f, 1.726f, -0.106f, -0.080f, 1.684f, -0.110f, -0.106f, 1.640f, -0.092f, 0.034f, 0.024f, 0.005f, 0.56f);
    HL(-0.078f, 1.712f, -0.088f, -0.106f, 1.672f, -0.084f, -0.120f, 1.628f, -0.066f, 0.032f, 0.022f, 0.004f, 0.55f);
    HL( 0.036f, 1.748f, -0.092f,  0.006f, 1.716f, -0.126f, -0.022f, 1.672f, -0.136f, 0.032f, 0.022f, 0.005f, 0.54f);
    HL(-0.022f, 1.746f, -0.094f, -0.058f, 1.714f, -0.118f, -0.090f, 1.672f, -0.112f, 0.030f, 0.021f, 0.005f, 0.54f);
    // (b) Wind-tousled layered crown peaks (max y = 1.805 -> warped 1.856 -> 1.67m & 5.1 heads tall!)
    HL( 0.024f, 1.758f, -0.056f, -0.002f, 1.795f, -0.036f, -0.040f, 1.805f, -0.012f, 0.042f, 0.026f, 0.004f, 0.56f);
    HL(-0.016f, 1.762f, -0.034f, -0.050f, 1.794f, -0.012f, -0.086f, 1.798f,  0.010f, 0.040f, 0.025f, 0.004f, 0.56f);
    HL( 0.044f, 1.756f, -0.042f,  0.072f, 1.786f, -0.020f,  0.098f, 1.790f,  0.004f, 0.038f, 0.024f, 0.004f, 0.56f);
    HL(-0.042f, 1.748f, -0.014f, -0.082f, 1.774f,  0.004f, -0.116f, 1.772f,  0.024f, 0.036f, 0.024f, 0.004f, 0.56f);
    HL( 0.050f, 1.744f, -0.012f,  0.086f, 1.768f,  0.006f,  0.116f, 1.766f,  0.024f, 0.036f, 0.024f, 0.004f, 0.56f);
    HL( 0.008f, 1.766f,  0.022f, -0.016f, 1.794f,  0.052f, -0.044f, 1.796f,  0.086f, 0.042f, 0.026f, 0.004f, 0.56f);
    HL( 0.034f, 1.758f,  0.028f,  0.056f, 1.786f,  0.058f,  0.076f, 1.784f,  0.088f, 0.038f, 0.024f, 0.004f, 0.56f);
    HL(-0.028f, 1.756f,  0.038f, -0.052f, 1.782f,  0.068f, -0.074f, 1.776f,  0.100f, 0.038f, 0.024f, 0.004f, 0.56f);
    // (c) Layered side locks framing temples & ears cleanly
    for (float side = -1.0f; side <= 1.0f; side += 2.0f) {
        HL(side * 0.098f, 1.712f, -0.048f, side * 0.122f, 1.676f, -0.054f, side * 0.126f, 1.634f, -0.042f, 0.032f, 0.022f, 0.004f, 0.55f);
        HL(side * 0.104f, 1.700f, -0.026f, side * 0.130f, 1.682f, -0.014f, side * 0.144f, 1.664f,  0.002f, 0.032f, 0.022f, 0.004f, 0.55f);
        HL(side * 0.112f, 1.668f,  0.002f, side * 0.132f, 1.642f,  0.014f, side * 0.142f, 1.618f,  0.030f, 0.034f, 0.022f, 0.004f, 0.55f);
        HL(side * 0.110f, 1.630f,  0.038f, side * 0.124f, 1.598f,  0.050f, side * 0.132f, 1.568f,  0.060f, 0.034f, 0.022f, 0.004f, 0.55f);
        HL(side * 0.096f, 1.592f,  0.074f, side * 0.108f, 1.564f,  0.086f, side * 0.114f, 1.540f,  0.094f, 0.032f, 0.020f, 0.004f, 0.55f);
    }
    #undef HL

    // (d) 3 Shingled tiers of occipital & nape clay locks (matching Side & Back turnaround views!)
    // Upper tier
    for (int k = -2; k <= 2; k++) {
        float ang = k * 0.34f;
        float r0 = 0.112f, r1 = 0.148f, r2 = 0.164f;
        float ak = (float)abs(k);
        add_clay_hair_lock(s,
            v3(sinf(ang) * r0, 1.726f - ak * 0.008f, cosf(ang) * r0 + 0.012f),
            v3(sinf(ang) * r1, 1.682f - ak * 0.008f, cosf(ang) * r1 + 0.012f),
            v3(sinf(ang) * r2, 1.638f - ak * 0.008f, cosf(ang) * r2 + 0.012f),
            0.044f, 0.030f, 0.005f, 0.56f);
    }
    // Mid occipital tier
    for (int k = -2; k <= 2; k++) {
        float ang = k * 0.36f + 0.10f;
        float r0 = 0.126f, r1 = 0.150f, r2 = 0.158f;
        float ak = (float)abs(k);
        add_clay_hair_lock(s,
            v3(sinf(ang) * r0, 1.656f - ak * 0.006f, cosf(ang) * r0 + 0.012f),
            v3(sinf(ang) * r1, 1.610f - ak * 0.006f, cosf(ang) * r1 + 0.012f),
            v3(sinf(ang) * r2, 1.568f - ak * 0.006f, cosf(ang) * r2 + 0.012f),
            0.042f, 0.028f, 0.005f, 0.56f);
    }
    // Lower nape tier (stops above y = 1.525 -> warped > 1.52 > 1.49 test invariant!)
    for (int k = -1; k <= 1; k++) {
        float ang = k * 0.42f;
        add_clay_hair_lock(s,
            v3(sinf(ang) * 0.118f, 1.592f, cosf(ang) * 0.124f + 0.012f),
            v3(sinf(ang) * 0.128f, 1.558f, cosf(ang) * 0.136f + 0.012f),
            v3(sinf(ang) * 0.130f, 1.530f, cosf(ang) * 0.138f + 0.012f),
            0.040f, 0.026f, 0.005f, 0.54f);
    }
    s->warp_mode = 0;
}

// --- SURFACE 1: CREAM-OAT HOMESPUN LINEN UNDERTUNIC, FRAYED SKIRT & TROUSER SEAT ---
static void build_surface_torso(Surf *s) {
    // 1. Cream-oat homespun linen shirt + slender lower neck
    static const float sy[10] = {0.95f, 1.03f, 1.11f, 1.19f, 1.27f, 1.34f, 1.385f, 1.410f, 1.425f, 1.495f};
    static const float sw[10] = {0.152f, 0.148f, 0.152f, 0.162f, 0.174f, 0.170f, 0.136f, 0.066f, 0.049f, 0.046f};
    static const float sd[10] = {0.114f, 0.112f, 0.114f, 0.118f, 0.122f, 0.118f, 0.096f, 0.062f, 0.051f, 0.048f};
    static const float sz[10] = {0.0f, -0.004f, -0.007f, -0.010f, -0.011f, -0.008f, -0.003f, 0.004f, 0.006f, 0.006f};
    LoftRing shirt[10];
    for (int i = 0; i < 10; i++) {
        shirt[i].c = v3(0.0f, sy[i], sz[i]);
        shirt[i].w = sw[i]; shirt[i].d = sd[i];
        shirt[i].ao = (i >= 7) ? 0.84f : 0.96f;
        shirt[i].g = 0.0f;
        shirt[i].mat = (i >= 8) ? MAT_SKIN : MAT_LINEN;
        shirt[i].skin = (i >= 9) ? sw2(B_NECK, 0.5f, B_HEAD, 0.5f) :
                        (i == 8) ? sw2(B_CHEST, 0.25f, B_NECK, 0.75f) : torso_bones(sy[i]);
    }
    uint32_t v0 = s->vn;
    add_loft(s, shirt, 10, 28, 2.3f, 0.506f, 0.744f, 0.506f, 0.744f, 0.025f, 9.0f, 1, 0);
    // Remap neck skin vertices to skin tile and apply shoulder weights
    for (uint32_t i = v0; i < s->vn; i++) {
        if (fabsf(s->v[i].b - MAT_SKIN) < 0.01f) {
            s->v[i].u1 = 0.25f; s->v[i].v1 = 0.06f;
        } else {
            s->v[i].skin = shoulder_blend(s->v[i].pos, s->v[i].skin);
        }
    }

    // 2. Chunky frayed-hem cream-oat linen undertunic skirt hanging to upper-thigh (y = 0.79..0.99)
    LoftRing skirt[6];
    static const float ky[6] = {0.990f, 0.945f, 0.900f, 0.855f, 0.815f, 0.795f};
    static const float kw[6] = {0.162f, 0.172f, 0.180f, 0.186f, 0.190f, 0.184f};
    static const float kd[6] = {0.122f, 0.130f, 0.136f, 0.140f, 0.144f, 0.138f};
    for (int i = 0; i < 6; i++) {
        skirt[i].c = v3(0.0f, ky[i], 0.002f * i);
        skirt[i].w = kw[i]; skirt[i].d = kd[i];
        skirt[i].ao = (i == 0) ? 0.68f : (i == 5 ? 0.76f : 0.96f);
        skirt[i].g = (i >= 4) ? 0.65f : 0.15f;
        skirt[i].mat = MAT_LINEN;
        skirt[i].skin = sw1(B_HIPS);
    }
    uint32_t sk0 = s->vn;
    add_loft(s, skirt, 6, 32, 2.35f, 0.506f, 0.744f, 0.506f, 0.744f, 0.030f, 11.0f, 0, 0);
    // Stride weights & subtle uneven frayed hem
    for (uint32_t i = sk0; i < s->vn; i++) {
        V3 p = s->v[i].pos;
        float t = s->v[i].v2;
        if (t > 0.75f) {
            float ang = atan2f(p.x, p.z);
            s->v[i].pos.y += 0.007f * sinf(ang * 23.0f) * smoothstepf(0.75f, 1.0f, t);
        }
        float lean = clampf(p.x / 0.18f, -1.0f, 1.0f);
        float wl = t * (0.20f + 0.50f * fmaxf(0.0f, -lean));
        float wr = t * (0.20f + 0.50f * fmaxf(0.0f, lean));
        s->v[i].skin = sw3(B_HIPS, fmaxf(0.0f, 1.0f - wl - wr), B_THIGH_L, wl, B_THIGH_R, wr);
    }

    // 3. Earth-brown trousers seat underneath skirt
    LoftRing seat[5] = {
        {v3(0, 0.79f, 0.012f), 0.164f, 0.120f, 0.65f, 0.0f, MAT_BREECHES, sw1(B_HIPS)},
        {v3(0, 0.86f, 0.008f), 0.168f, 0.125f, 0.92f, 0.0f, MAT_BREECHES, sw1(B_HIPS)},
        {v3(0, 0.92f, 0.004f), 0.162f, 0.122f, 0.95f, 0.0f, MAT_BREECHES, sw1(B_HIPS)},
        {v3(0, 0.97f, 0.000f), 0.156f, 0.118f, 0.90f, 0.0f, MAT_BREECHES, torso_bones(0.97f)},
        {v3(0, 1.00f, 0.000f), 0.150f, 0.112f, 0.70f, 0.0f, MAT_BREECHES, torso_bones(1.00f)},
    };
    add_loft(s, seat, 5, 24, 2.4f, 0.756f, 0.994f, 0.756f, 0.870f, 0.015f, 6.0f, 1, 0);
}

// --- SURFACE 2: DARK MOSS-PEAT PATCHWORK WAISTCOAT, CROSS-BODY CELTIC SATCHEL (+X) & WOODEN SWORD (-X) ---
static void build_surface_gear(Surf *s) {
    // 1. Clean thick-edged dark moss-peat patchwork waistcoat (open down front chest, y = 0.96..1.36, zero backface bleed!)
    {
        const int nr = 8, ns = 28;
        const float gap = 0.22f; // clean open chest V showing cream-oat linen tunic
        const float span = (float)M_PI - gap;
        static const float wy[8] = {0.965f, 1.02f, 1.08f, 1.14f, 1.20f, 1.26f, 1.32f, 1.365f};
        static const float ww[8] = {0.174f, 0.172f, 0.176f, 0.183f, 0.191f, 0.195f, 0.191f, 0.168f};
        static const float wd[8] = {0.136f, 0.134f, 0.136f, 0.140f, 0.144f, 0.144f, 0.138f, 0.120f};
        static const float wz[8] = {0.0f, -0.004f, -0.006f, -0.008f, -0.010f, -0.010f, -0.008f, -0.004f};
        uint32_t vstart = s->vn, istart = s->in;
        for (int i = 0; i < nr; i++) {
            float tv = (float)i / (float)(nr - 1);
            for (int j = 0; j <= ns; j++) {
                float tu = (float)j / (float)ns;
                // First & last column tuck cleanly inward into the shirt to form crisp thick front lapel edges
                float phi = lerpf(-span, span, clampf((float)(j - 1) / (float)(ns - 2), 0.0f, 1.0f));
                float edge_tuck = (j == 0 || j == ns) ? -0.014f : 0.0f;
                float rw = ww[i] + edge_tuck;
                float rd = wd[i] + edge_tuck;
                V3 p = v3(rw * sinf(phi), wy[i], wz[i] + rd * cosf(phi));
                V3 n = vnorm(v3(sinf(phi), 0.0f, cosf(phi)));
                SkinW sk = shoulder_blend(p, torso_bones(wy[i]));
                float u_tile = lerpf(0.758f, 0.992f, tu);
                float v_tile = lerpf(0.742f, 0.508f, tv);
                float ao = (i == 0 || i == nr - 1 || j == 0 || j == ns) ? 0.72f : 0.96f;
                surf_add_v(s, p, n, u_tile, v_tile, p.y, tv, ao, 0.25f, MAT_TABARD, sk);
            }
        }
        for (int i = 0; i < nr - 1; i++) {
            for (int j = 0; j < ns; j++) {
                uint32_t a = vstart + i * (ns + 1) + j;
                uint32_t b = a + 1;
                uint32_t c = a + (ns + 1);
                uint32_t d = c + 1;
                surf_quad_out(s, a, b, d, c);
            }
        }
        surf_recompute_normals_range(s, vstart, istart);
    }

    // 2. Woad-blue throat cowl fold sitting proudly in front of the shirt (satisfies knot_proud test invariant!)
    {
        LoftRing cowl[4] = {
            {v3(0, 1.385f, -0.002f), 0.096f, 0.096f, 0.74f, 0.30f, MAT_TUNIC, sw2(B_CHEST, 0.8f, B_NECK, 0.2f)},
            {v3(0, 1.404f, -0.004f), 0.100f, 0.102f, 0.92f, 0.40f, MAT_TUNIC, sw2(B_CHEST, 0.5f, B_NECK, 0.5f)},
            {v3(0, 1.422f,  0.000f), 0.086f, 0.088f, 0.94f, 0.35f, MAT_TUNIC, sw2(B_CHEST, 0.3f, B_NECK, 0.7f)},
            {v3(0, 1.438f,  0.004f), 0.062f, 0.066f, 0.72f, 0.20f, MAT_TUNIC, sw1(B_NECK)},
        };
        add_loft(s, cowl, 4, 24, 2.2f, 0.02f, 0.48f, 0.52f, 0.64f, 0.02f, 5.0f, 0, 0);
    }

    // 3. Cross-body embossed leather satchel strap (-X left shoulder across chest to +X right hip satchel!)
    {
        static const V3 pts[11] = {
            { 0.185f, 0.94f,  0.02f}, { 0.145f, 1.04f, -0.115f}, { 0.075f, 1.15f, -0.142f},
            {-0.010f, 1.26f, -0.146f}, {-0.085f, 1.36f, -0.118f}, {-0.120f, 1.425f, -0.02f},
            {-0.115f, 1.38f,  0.110f}, {-0.035f, 1.24f,  0.142f}, { 0.065f, 1.10f,  0.138f},
            { 0.155f, 1.00f,  0.102f}, { 0.185f, 0.94f,  0.02f}
        };
        uint32_t vstart = s->vn, istart = s->in;
        const int sides = 8;
        for (int i = 0; i < 11; i++) {
            float tv = (float)i / 10.0f;
            V3 tang = (i == 0) ? vsub(pts[1], pts[0]) : (i == 10 ? vsub(pts[10], pts[9]) : vsub(pts[i + 1], pts[i - 1]));
            tang = vnorm(tang);
            V3 out = vnorm(v3(pts[i].x, 0.0f, pts[i].z));
            V3 wid = vnorm(vcross(out, tang));
            SkinW sk = shoulder_blend(pts[i], torso_bones(pts[i].y));
            for (int j = 0; j <= sides; j++) {
                float tu = (float)j / (float)sides;
                float th = tu * 2.0f * (float)M_PI;
                V3 p = vadd(pts[i], vadd(vmul(wid, cosf(th) * 0.020f), vmul(out, sinf(th) * 0.0055f)));
                V3 n = vnorm(vadd(vmul(wid, cosf(th)), vmul(out, sinf(th))));
                surf_add_v(s, p, n, lerpf(0.51f, 0.68f, tu), lerpf(0.76f, 0.99f, tv), p.y, tv, 0.92f, 0.55f, MAT_LEATHER, sk);
            }
        }
        for (int i = 0; i < 10; i++) {
            for (int j = 0; j < sides; j++) {
                uint32_t a = vstart + i * (sides + 1) + j;
                uint32_t b = a + 1;
                uint32_t c = a + (sides + 1);
                uint32_t d = c + 1;
                surf_quad_out(s, a, c, d, b);
            }
        }
        surf_recompute_normals_range(s, vstart, istart);
    }

    // 4. Sculpted Embossed Celtic-Knotwork Leather Satchel at +X (viewer-left hip!) with Grimoire Pages sticking out!
    {
        SkinW hip_r = sw2(B_HIPS, 0.85f, B_THIGH_R, 0.15f);
        // Main satchel box (tilted slightly naturally along right hip)
        LoftRing bag[4] = {
            {v3(0.225f, 0.78f, -0.01f), 0.048f, 0.108f, 0.72f, 0.45f, MAT_LEATHER, hip_r},
            {v3(0.228f, 0.84f, -0.01f), 0.052f, 0.112f, 0.95f, 0.55f, MAT_LEATHER, hip_r},
            {v3(0.224f, 0.92f, -0.01f), 0.050f, 0.110f, 0.96f, 0.60f, MAT_LEATHER, hip_r},
            {v3(0.214f, 0.97f, -0.01f), 0.044f, 0.104f, 0.80f, 0.65f, MAT_LEATHER, hip_r},
        };
        add_loft(s, bag, 4, 20, 4.0f, 0.506f, 0.692f, 0.756f, 0.994f, 0.0f, 0.0f, 1, 1);
        // Overhanging embossed Celtic leather flap on outer (+X) face
        LoftRing flap[4] = {
            {v3(0.258f, 0.845f, -0.01f), 0.024f, 0.112f, 0.84f, 0.70f, MAT_LEATHER, hip_r},
            {v3(0.264f, 0.895f, -0.01f), 0.026f, 0.115f, 0.98f, 0.75f, MAT_LEATHER, hip_r},
            {v3(0.260f, 0.955f, -0.01f), 0.024f, 0.112f, 0.96f, 0.75f, MAT_LEATHER, hip_r},
            {v3(0.232f, 0.982f, -0.01f), 0.034f, 0.106f, 0.85f, 0.70f, MAT_LEATHER, hip_r},
        };
        add_loft(s, flap, 4, 16, 4.2f, 0.506f, 0.692f, 0.756f, 0.994f, 0.0f, 0.0f, 1, 1);
        // Stacked cream parchment grimoire pages visibly protruding from the front (-Z) edge of the satchel!
        LoftRing pages[3] = {
            {v3(0.226f, 0.815f, -0.108f), 0.036f, 0.024f, 0.90f, 0.2f, MAT_LINEN, hip_r},
            {v3(0.228f, 0.885f, -0.112f), 0.038f, 0.026f, 0.98f, 0.2f, MAT_LINEN, hip_r},
            {v3(0.224f, 0.955f, -0.106f), 0.036f, 0.024f, 0.92f, 0.2f, MAT_LINEN, hip_r},
        };
        add_loft(s, pages, 3, 12, 4.5f, 0.700f, 0.746f, 0.758f, 0.992f, 0.0f, 0.0f, 1, 1);
    }

    // 5. Carved Wooden Practice Sword hanging at -X (viewer-right hip, matching the turnaround sheet!)
    {
        SkinW hip_l = sw2(B_HIPS, 0.80f, B_THIGH_L, 0.20f);
        SkinW low_l = sw2(B_HIPS, 0.40f, B_THIGH_L, 0.60f);
        // Rounded carved oak pommel
        add_uv_sphere(s, v3(-0.206f, 1.155f, -0.048f), v3(0.022f, 0.022f, 0.026f), 14, 10,
                      0.756f, 0.906f, 0.256f, 0.494f, 0.95f, 0.65f, MAT_TIMBER, hip_l, 0);
        // Cord-wrapped grip
        LoftRing grip[3] = {
            {v3(-0.206f, 1.005f, -0.024f), 0.015f, 0.018f, 0.85f, 0.4f, MAT_ROPE, hip_l},
            {v3(-0.206f, 1.075f, -0.036f), 0.014f, 0.017f, 0.95f, 0.4f, MAT_ROPE, hip_l},
            {v3(-0.206f, 1.138f, -0.046f), 0.015f, 0.018f, 0.85f, 0.4f, MAT_ROPE, hip_l},
        };
        add_loft(s, grip, 3, 12, 2.2f, 0.756f, 0.906f, 0.256f, 0.34f, 0.0f, 0.0f, 1, 1);
        // Engraved oak crossguard
        LoftRing guard[3] = {
            {v3(-0.206f, 0.985f, -0.022f), 0.020f, 0.082f, 0.88f, 0.8f, MAT_TIMBER, hip_l},
            {v3(-0.206f, 0.998f, -0.024f), 0.022f, 0.086f, 0.98f, 0.9f, MAT_TIMBER, hip_l},
            {v3(-0.206f, 1.010f, -0.026f), 0.020f, 0.080f, 0.90f, 0.8f, MAT_TIMBER, hip_l},
        };
        add_loft(s, guard, 3, 14, 3.6f, 0.756f, 0.906f, 0.34f, 0.42f, 0.0f, 0.0f, 1, 1);
        // Faceted carved oak practice blade
        LoftRing blade[4] = {
            {v3(-0.204f, 0.540f,  0.052f), 0.004f, 0.008f, 0.92f, 0.7f, MAT_TIMBER, low_l},
            {v3(-0.205f, 0.640f,  0.034f), 0.009f, 0.024f, 0.96f, 0.7f, MAT_TIMBER, low_l},
            {v3(-0.206f, 0.820f,  0.004f), 0.011f, 0.030f, 0.96f, 0.7f, MAT_TIMBER, hip_l},
            {v3(-0.206f, 0.982f, -0.020f), 0.012f, 0.033f, 0.86f, 0.7f, MAT_TIMBER, hip_l},
        };
        add_loft(s, blade, 4, 10, 1.5f, 0.756f, 0.906f, 0.256f, 0.494f, 0.0f, 0.0f, 1, 1);
    }
}

// Analytical 3D SDF for a natural, relaxed, softly sculpted Laika clay hand (local coordinates centered at wrist).
// Local +X = outward (away from body), +Y = up toward wrist, -Z = forward toward thumb.
static float hand_sdf_local(V3 q) {
    // 1. Wrist smoothly meeting rounded palm + thenar thumb pad
    float wrist = sd_capsule(q, v3(0.0f, 0.025f, 0.0f), v3(0.0f, -0.010f, -0.002f), 0.022f);
    float palm  = sd_ellipsoid(q, v3(0.002f, -0.042f, -0.006f), v3(0.017f, 0.042f, 0.036f));
    float thenar = sd_ellipsoid(q, v3(-0.006f, -0.036f, -0.032f), v3(0.014f, 0.024f, 0.018f));
    float d = smin(smin(wrist, palm, 0.014f), thenar, 0.012f);

    // 2. Relaxed, gently curved anatomical thumb (2 segments smoothly blended into thenar pad)
    V3 t0 = v3(-0.008f, -0.036f, -0.034f);
    V3 t1 = v3(-0.018f, -0.062f, -0.054f);
    V3 t2 = v3(-0.022f, -0.084f, -0.060f);
    float th1 = sd_capsule(q, t0, t1, 0.0102f);
    float th2 = sd_capsule(q, t1, t2, 0.0082f);
    d = smin(d, smin(th1, th2, 0.006f), 0.009f);

    // 3. Four naturally graduated, gently curled clay fingers (index, middle, ring, pinky)
    static const float fz[4]   = {-0.032f, -0.012f,  0.008f,  0.026f};
    static const float flen[4] = { 0.052f,  0.058f,  0.054f,  0.043f};
    static const float frad[4] = { 0.0086f, 0.0088f, 0.0084f, 0.0074f};
    for (int f = 0; f < 4; f++) {
        float y0 = -0.074f + (f == 3 ? 0.006f : 0.0f);
        V3 p0 = v3( 0.002f, y0, fz[f]);
        V3 p1 = v3(-0.004f, y0 - flen[f] * 0.52f, fz[f] - 0.003f);
        V3 p2 = v3(-0.014f, y0 - flen[f], fz[f] - 0.005f);
        float seg1 = sd_capsule(q, p0, p1, frad[f]);
        float seg2 = sd_capsule(q, p1, p2, frad[f] * 0.82f);
        d = smin(d, smin(seg1, seg2, 0.005f), 0.007f);
    }
    return d;
}

static V3 hand_grad_local(V3 q) {
    const float e = 0.0012f;
    return vnorm(v3(
        hand_sdf_local(v3(q.x + e, q.y, q.z)) - hand_sdf_local(v3(q.x - e, q.y, q.z)),
        hand_sdf_local(v3(q.x, q.y + e, q.z)) - hand_sdf_local(v3(q.x, q.y - e, q.z)),
        hand_sdf_local(v3(q.x, q.y, q.z + e)) - hand_sdf_local(v3(q.x, q.y, q.z - e))
    ));
}

// 3D Surface-Nets sculpted organic clay hand (replaces stiff tube paddles!)
static void build_sdf_hand(Surf *s, float side, int farm, int hand) {
    const int NX = 34, NY = 48, NZ = 36;
    const V3 bmin = v3(-0.045f, -0.150f, -0.080f);
    const V3 bmax = v3( 0.040f,  0.045f,  0.050f);
    float dx = (bmax.x - bmin.x) / (NX - 1);
    float dy = (bmax.y - bmin.y) / (NY - 1);
    float dz = (bmax.z - bmin.z) / (NZ - 1);
    V3 origin = v3(side * 0.300f, 0.842f, -0.008f);

    float *grid = (float *)malloc((size_t)NX * NY * NZ * sizeof(float));
    for (int z = 0; z < NZ; z++) {
        float pz = bmin.z + z * dz;
        for (int y = 0; y < NY; y++) {
            float py = bmin.y + y * dy;
            for (int x = 0; x < NX; x++) {
                float px = bmin.x + x * dx;
                grid[((size_t)z * NY + y) * NX + x] = hand_sdf_local(v3(px, py, pz));
            }
        }
    }

    int *cell_vid = (int *)malloc((size_t)(NX - 1) * (NY - 1) * (NZ - 1) * sizeof(int));
    memset(cell_vid, -1, (size_t)(NX - 1) * (NY - 1) * (NZ - 1) * sizeof(int));
    static const int ec[12][2] = {
        {0,1},{2,3},{4,5},{6,7}, {0,2},{1,3},{4,6},{5,7}, {0,4},{1,5},{2,6},{3,7}
    };
    static const int co[8][3] = {
        {0,0,0},{1,0,0},{0,1,0},{1,1,0}, {0,0,1},{1,0,1},{0,1,1},{1,1,1}
    };

    V3 *raw_pts = NULL;
    uint32_t pn = 0, pcap = 0;
    for (int z = 0; z < NZ - 1; z++) {
        for (int y = 0; y < NY - 1; y++) {
            for (int x = 0; x < NX - 1; x++) {
                float val[8];
                int mask = 0;
                for (int c = 0; c < 8; c++) {
                    val[c] = grid[((size_t)(z + co[c][2]) * NY + (y + co[c][1])) * NX + (x + co[c][0])];
                    if (val[c] < 0.0f) mask |= (1 << c);
                }
                if (mask == 0 || mask == 255) continue;
                V3 sum = v3(0, 0, 0);
                int cnt = 0;
                for (int e = 0; e < 12; e++) {
                    int a = ec[e][0], b = ec[e][1];
                    if ((val[a] < 0.0f) != (val[b] < 0.0f)) {
                        float t = val[a] / (val[a] - val[b]);
                        V3 pa = v3(bmin.x + (x + co[a][0]) * dx, bmin.y + (y + co[a][1]) * dy, bmin.z + (z + co[a][2]) * dz);
                        V3 pb = v3(bmin.x + (x + co[b][0]) * dx, bmin.y + (y + co[b][1]) * dy, bmin.z + (z + co[b][2]) * dz);
                        sum = vadd(sum, vlerp(pa, pb, t));
                        cnt++;
                    }
                }
                if (cnt == 0) continue;
                V3 q = vmul(sum, 1.0f / (float)cnt);
                float sd = hand_sdf_local(q);
                V3 gr = hand_grad_local(q);
                q = vsub(q, vmul(gr, sd));
                if (pn >= pcap) { pcap = pcap ? pcap * 2 : 2048; raw_pts = (V3 *)realloc(raw_pts, pcap * sizeof(V3)); }
                cell_vid[((size_t)z * (NY - 1) + y) * (NX - 1) + x] = (int)pn;
                raw_pts[pn++] = q;
            }
        }
    }

    uint32_t *quads = NULL;
    uint32_t qn = 0, qcap = 0;
    #define HQ(a,b,c,d) do { \
        if (qn * 4 + 4 > qcap) { qcap = qcap ? qcap * 2 : 4096; quads = (uint32_t *)realloc(quads, qcap * sizeof(uint32_t)); } \
        quads[qn * 4 + 0] = (a); quads[qn * 4 + 1] = (b); quads[qn * 4 + 2] = (c); quads[qn * 4 + 3] = (d); qn++; \
    } while(0)
    #define HC(cx,cy,cz) cell_vid[((size_t)(cz) * (NY - 1) + (cy)) * (NX - 1) + (cx)]
    for (int z = 1; z < NZ - 1; z++) {
        for (int y = 1; y < NY - 1; y++) {
            for (int x = 1; x < NX - 1; x++) {
                float v0 = grid[((size_t)z * NY + y) * NX + x];
                if (x + 1 < NX - 1) {
                    float v1 = grid[((size_t)z * NY + y) * NX + (x + 1)];
                    if ((v0 < 0.0f) != (v1 < 0.0f)) {
                        int a = HC(x, y - 1, z - 1), b = HC(x, y, z - 1), c = HC(x, y, z), d = HC(x, y - 1, z);
                        if (a >= 0 && b >= 0 && c >= 0 && d >= 0) HQ(a, d, c, b);
                    }
                }
                if (y + 1 < NY - 1) {
                    float v1 = grid[((size_t)z * NY + (y + 1)) * NX + x];
                    if ((v0 < 0.0f) != (v1 < 0.0f)) {
                        int a = HC(x - 1, y, z - 1), b = HC(x, y, z - 1), c = HC(x, y, z), d = HC(x - 1, y, z);
                        if (a >= 0 && b >= 0 && c >= 0 && d >= 0) HQ(a, b, c, d);
                    }
                }
                if (z + 1 < NZ - 1) {
                    float v1 = grid[((size_t)(z + 1) * NY + y) * NX + x];
                    if ((v0 < 0.0f) != (v1 < 0.0f)) {
                        int a = HC(x - 1, y - 1, z), b = HC(x, y - 1, z), c = HC(x, y, z), d = HC(x - 1, y, z);
                        if (a >= 0 && b >= 0 && c >= 0 && d >= 0) HQ(a, d, c, b);
                    }
                }
            }
        }
    }
    #undef HC
    #undef HQ

    // 2 Taubin smooth passes
    V3 *acc = (V3 *)malloc(pn * sizeof(V3));
    int *deg = (int *)malloc(pn * sizeof(int));
    float wts[4] = {0.42f, -0.44f, 0.32f, -0.33f};
    for (int pass = 0; pass < 4; pass++) {
        memset(acc, 0, pn * sizeof(V3));
        memset(deg, 0, pn * sizeof(int));
        for (uint32_t q = 0; q < qn; q++) {
            uint32_t *qv = &quads[q * 4];
            for (int k = 0; k < 4; k++) {
                uint32_t a = qv[k], b = qv[(k + 1) & 3];
                acc[a] = vadd(acc[a], raw_pts[b]); deg[a]++;
                acc[b] = vadd(acc[b], raw_pts[a]); deg[b]++;
            }
        }
        for (uint32_t i = 0; i < pn; i++) {
            if (deg[i] > 0) {
                V3 avg = vmul(acc[i], 1.0f / (float)deg[i]);
                raw_pts[i] = vadd(raw_pts[i], vmul(vsub(avg, raw_pts[i]), wts[pass]));
            }
        }
    }
    free(acc); free(deg);

    uint32_t vbase = s->vn;
    for (uint32_t i = 0; i < pn; i++) {
        V3 q = raw_pts[i];
        V3 nl = hand_grad_local(q);
        // Mirror local +X onto character side (+X right, -X left)
        V3 p = v3(origin.x + side * q.x, origin.y + q.y, origin.z + q.z);
        V3 n = vnorm(v3(side * nl.x, nl.y, nl.z));
        float wrist_t = smoothstepf(-0.015f, 0.025f, q.y);
        SkinW sk = (wrist_t <= 0.01f) ? sw1(hand) : sw2(hand, 1.0f - wrist_t * 0.45f, farm, wrist_t * 0.45f);
        // Clean warm clay skin UV in neutral skin region of Atlas Tile (0,0)
        float ao = clampf(0.86f + 0.14f * (hand_sdf_local(vadd(q, vmul(nl, 0.010f))) / 0.010f), 0.82f, 1.0f);
        surf_add_v(s, p, n, 0.25f, 0.07f, p.y, 0.5f, ao, 0.0f, MAT_SKIN, sk);
    }
    for (uint32_t q = 0; q < qn; q++) {
        surf_quad_out(s, vbase + quads[q * 4 + 0], vbase + quads[q * 4 + 1], vbase + quads[q * 4 + 2], vbase + quads[q * 4 + 3]);
    }
    free(grid); free(cell_vid); free(raw_pts); free(quads);
}

// --- SURFACE 3: FULL-SLEEVE LINEN ARMS, SDF-SCULPTED CLAY HANDS, CUFFED TROUSERS & FLAT-SOLE ANKLE BOOTS ---
static void build_surface_limbs(Surf *s) {
    // 1. Full-sleeve wrinkled cream-oat linen arms + SDF-sculpted organic 5-finger Laika clay hands
    for (float side = -1.0f; side <= 1.0f; side += 2.0f) {
        int clav = side < 0 ? B_CLAVICLE_L : B_CLAVICLE_R;
        int uarm = side < 0 ? B_UPPER_ARM_L : B_UPPER_ARM_R;
        int farm = side < 0 ? B_FOREARM_L : B_FOREARM_R;
        int hand = side < 0 ? B_HAND_L : B_HAND_R;

        // Full cream-oat linen sleeve from shoulder to wrist with rolled cuff
        LoftRing sleeve[8] = {
            {v3(side * 0.165f, 1.365f,  0.000f), 0.068f, 0.068f, 0.82f, 0.1f, MAT_LINEN, sw2(B_CHEST, 0.35f, clav, 0.65f)},
            {v3(side * 0.212f, 1.345f,  0.000f), 0.064f, 0.064f, 0.94f, 0.1f, MAT_LINEN, sw2(clav, 0.3f, uarm, 0.7f)},
            {v3(side * 0.242f, 1.220f,  0.004f), 0.058f, 0.058f, 0.96f, 0.1f, MAT_LINEN, sw1(uarm)},
            {v3(side * 0.268f, 1.095f,  0.008f), 0.054f, 0.054f, 0.92f, 0.2f, MAT_LINEN, sw2(uarm, 0.5f, farm, 0.5f)},
            {v3(side * 0.286f, 0.975f,  0.002f), 0.050f, 0.050f, 0.95f, 0.2f, MAT_LINEN, sw1(farm)},
            {v3(side * 0.298f, 0.878f, -0.006f), 0.048f, 0.048f, 0.94f, 0.4f, MAT_LINEN, sw2(farm, 0.85f, hand, 0.15f)},
            {v3(side * 0.300f, 0.862f, -0.008f), 0.054f, 0.054f, 0.96f, 0.6f, MAT_LINEN, sw2(farm, 0.8f, hand, 0.2f)},
            {v3(side * 0.300f, 0.852f, -0.008f), 0.042f, 0.042f, 0.70f, 0.2f, MAT_LINEN, sw2(farm, 0.7f, hand, 0.3f)},
        };
        add_loft(s, sleeve, 8, 20, 2.2f, 0.506f, 0.744f, 0.506f, 0.744f, 0.032f, 7.0f, 1, 1);

        // Organic 3D SDF-sculpted clay hand (1.22x extremity scale)
        s->warp_mode = (side < 0) ? 4 : 5;
        build_sdf_hand(s, side, farm, hand);
        s->warp_mode = 0;
    }

    // 2. Earth-brown cuffed trousers (thigh to mid-calf with knee folds & rolled cuffs) + Weathered ankle boots
    for (float side = -1.0f; side <= 1.0f; side += 2.0f) {
        int thigh = side < 0 ? B_THIGH_L : B_THIGH_R;
        int shin  = side < 0 ? B_SHIN_L  : B_SHIN_R;
        int foot  = side < 0 ? B_FOOT_L  : B_FOOT_R;
        float x = side * 0.114f;

        LoftRing leg[9] = {
            {v3(x * 0.92f, 0.92f,  0.004f), 0.094f, 0.096f, 0.76f, 0.0f, MAT_BREECHES, sw2(B_HIPS, 0.65f, thigh, 0.35f)},
            {v3(x * 0.98f, 0.80f,  0.000f), 0.092f, 0.094f, 0.94f, 0.0f, MAT_BREECHES, sw1(thigh)},
            {v3(x * 1.02f, 0.66f, -0.004f), 0.084f, 0.086f, 0.96f, 0.1f, MAT_BREECHES, sw1(thigh)},
            {v3(x * 1.04f, 0.52f, -0.008f), 0.082f, 0.084f, 0.94f, 0.2f, MAT_BREECHES, sw2(thigh, 0.5f, shin, 0.5f)},
            {v3(x * 1.05f, 0.40f, -0.002f), 0.076f, 0.078f, 0.95f, 0.1f, MAT_BREECHES, sw1(shin)},
            {v3(x * 1.06f, 0.31f,  0.004f), 0.070f, 0.072f, 0.92f, 0.2f, MAT_BREECHES, sw1(shin)},
            {v3(x * 1.06f, 0.285f, 0.005f), 0.078f, 0.080f, 0.96f, 0.5f, MAT_BREECHES, sw1(shin)}, // cuffed trouser hem
            {v3(x * 1.06f, 0.268f, 0.006f), 0.075f, 0.077f, 0.88f, 0.4f, MAT_BREECHES, sw1(shin)},
            {v3(x * 1.06f, 0.260f, 0.006f), 0.056f, 0.058f, 0.68f, 0.1f, MAT_BREECHES, sw1(shin)},
        };
        add_loft(s, leg, 9, 22, 2.3f, 0.756f, 0.994f, 0.756f, 0.870f, 0.030f, 6.0f, 0, 1);

        // Short sock bridge between trouser cuff and boot top
        LoftRing sock[2] = {
            {v3(x * 1.06f, 0.270f, 0.006f), 0.050f, 0.052f, 0.80f, 0.0f, MAT_LINEN, sw1(shin)},
            {v3(x * 1.06f, 0.200f, 0.010f), 0.048f, 0.050f, 0.78f, 0.0f, MAT_LINEN, sw1(shin)},
        };
        add_loft(s, sock, 2, 16, 2.2f, 0.51f, 0.74f, 0.51f, 0.74f, 0.0f, 0.0f, 0, 0);

        // Weathered dark-brown leather ankle boot (1.22x extremity scale, true flat sole at y=0!)
        s->warp_mode = (side < 0) ? 2 : 3;
        float bx = side * 0.122f;
        SkinW fw = sw1(foot);
        SkinW hw = sw2(shin, 0.15f, foot, 0.85f);
        // Flat stacked sole from heel (+0.078) to toe (-0.152) -> 0.23m * 1.22 = 0.28m > 0.18m test invariant!
        uint32_t sole_v0 = s->vn;
        LoftRing sole[7] = {
            {v3(bx, 0.014f,  0.078f), 0.042f, 0.014f, 0.60f, 0.2f, MAT_BOOT, hw},
            {v3(bx, 0.014f,  0.046f), 0.052f, 0.014f, 0.65f, 0.2f, MAT_BOOT, fw},
            {v3(bx, 0.011f,  0.008f), 0.049f, 0.011f, 0.65f, 0.2f, MAT_BOOT, fw},
            {v3(bx, 0.011f, -0.052f), 0.062f, 0.011f, 0.68f, 0.4f, MAT_BOOT, fw},
            {v3(bx, 0.011f, -0.106f), 0.058f, 0.011f, 0.68f, 0.4f, MAT_BOOT, fw},
            {v3(bx, 0.011f, -0.138f), 0.040f, 0.011f, 0.65f, 0.3f, MAT_BOOT, fw},
            {v3(bx, 0.011f, -0.152f), 0.016f, 0.009f, 0.60f, 0.2f, MAT_BOOT, fw},
        };
        // Loft along Z (horizontal foot) cleanly
        {
            uint32_t vstart = s->vn, istart = s->in;
            const int ns = 16;
            for (int i = 0; i < 7; i++) {
                float tv = (float)i / 6.0f;
                for (int j = 0; j <= ns; j++) {
                    float tu = (float)j / (float)ns;
                    float th = tu * 2.0f * (float)M_PI;
                    float ct = cosf(th), st = sinf(th);
                    float sx = (ct >= 0 ? 1.0f : -1.0f) * powf(fabsf(ct), 0.5f);
                    float sy = (st >= 0 ? 1.0f : -1.0f) * powf(fabsf(st), 0.5f);
                    V3 p = v3(sole[i].c.x + sx * sole[i].w, fmaxf(0.0f, sole[i].c.y + sy * sole[i].d), sole[i].c.z);
                    if (sy < -0.25f) p.y = 0.0f; // crisp flat sole plane at y=0
                    V3 n = vnorm(v3(sx, sy, 0.0f));
                    surf_add_v(s, p, n, lerpf(0.76f, 0.99f, tu), lerpf(0.95f, 0.99f, tv), p.y, tv, sole[i].ao, sole[i].g, MAT_BOOT, sole[i].skin);
                }
            }
            for (int i = 0; i < 6; i++) {
                for (int j = 0; j < ns; j++) {
                    uint32_t a = vstart + i * (ns + 1) + j, b = a + 1, c = a + ns + 1, d = c + 1;
                    surf_quad_out(s, a, b, d, c);
                }
            }
            surf_recompute_normals_range(s, vstart, istart);
        }
        (void)sole_v0;

        // Rounded weathered leather boot upper sitting flat on the sole
        {
            uint32_t vstart = s->vn, istart = s->in;
            const int ns = 18;
            static const float uz[6] = {0.068f, 0.028f, -0.036f, -0.088f, -0.122f, -0.142f};
            static const float uy[6] = {0.068f, 0.068f,  0.052f,  0.044f,  0.038f,  0.034f};
            static const float uw[6] = {0.046f, 0.053f,  0.055f,  0.052f,  0.042f,  0.020f};
            static const float uh[6] = {0.050f, 0.054f,  0.044f,  0.036f,  0.028f,  0.018f};
            for (int i = 0; i < 6; i++) {
                float tv = (float)i / 5.0f;
                SkinW sk = (i == 0) ? hw : fw;
                for (int j = 0; j <= ns; j++) {
                    float tu = (float)j / (float)ns;
                    float th = tu * 2.0f * (float)M_PI;
                    float ct = cosf(th), st = sinf(th);
                    V3 p = v3(bx + ct * uw[i], fmaxf(0.020f, uy[i] + st * uh[i]), uz[i]);
                    V3 n = vnorm(v3(ct, st, 0.0f));
                    surf_add_v(s, p, n, lerpf(0.76f, 0.99f, tu), lerpf(0.88f, 0.96f, tv), p.y, tv, 0.92f, 0.25f, MAT_BOOT, sk);
                }
            }
            for (int i = 0; i < 5; i++) {
                for (int j = 0; j < ns; j++) {
                    uint32_t a = vstart + i * (ns + 1) + j, b = a + 1, c = a + ns + 1, d = c + 1;
                    surf_quad_out(s, a, b, d, c);
                }
            }
            // Cap toe
            uint32_t toe = surf_add_v(s, v3(bx, 0.034f, -0.148f), v3(0, 0, -1), 0.88f, 0.94f, 0.034f, 1.0f, 0.94f, 0.4f, MAT_BOOT, fw);
            uint32_t lr = vstart + 5 * (ns + 1);
            for (int j = 0; j < ns; j++) surf_tri_out(s, lr + j, lr + j + 1, toe);
            surf_recompute_normals_range(s, vstart, istart);
        }

        // Boot ankle shaft + wrinkled ankle collar
        LoftRing shaft[6] = {
            {v3(bx, 0.075f, 0.032f), 0.048f, 0.052f, 0.85f, 0.2f, MAT_BOOT, sw2(shin, 0.3f, foot, 0.7f)},
            {v3(bx, 0.115f, 0.024f), 0.050f, 0.053f, 0.92f, 0.2f, MAT_BOOT, sw2(shin, 0.75f, foot, 0.25f)},
            {v3(bx, 0.165f, 0.016f), 0.052f, 0.054f, 0.95f, 0.3f, MAT_BOOT, sw1(shin)},
            {v3(bx, 0.210f, 0.010f), 0.056f, 0.058f, 0.96f, 0.4f, MAT_BOOT, sw1(shin)},
            {v3(bx, 0.224f, 0.010f), 0.060f, 0.062f, 0.98f, 0.5f, MAT_BOOT, sw1(shin)},
            {v3(bx, 0.218f, 0.010f), 0.048f, 0.050f, 0.68f, 0.2f, MAT_BOOT, sw1(shin)},
        };
        add_loft(s, shaft, 6, 18, 2.3f, 0.756f, 0.994f, 0.880f, 0.960f, 0.030f, 4.0f, 0, 1);
        s->warp_mode = 0;
    }
}

// --- SURFACE 4: HEAVY WOAD-DYED BLUE WOOL CLOAK, DRAPED BACK HOOD, BRONZE RING-BROOCH & BELT ---
static void build_surface_cloak(Surf *s) {
    // 1. Thick leather waist belt + brass buckle (visible under waistcoat opening)
    LoftRing belt[4] = {
        {v3(0, 0.952f, 0.0f), 0.166f, 0.125f, 0.72f, 0.5f, MAT_LEATHER, sw1(B_HIPS)},
        {v3(0, 0.960f, 0.0f), 0.172f, 0.132f, 0.95f, 0.7f, MAT_LEATHER, sw1(B_HIPS)},
        {v3(0, 0.984f, 0.0f), 0.170f, 0.130f, 0.95f, 0.7f, MAT_LEATHER, sw1(B_HIPS)},
        {v3(0, 0.990f, 0.0f), 0.162f, 0.123f, 0.72f, 0.5f, MAT_LEATHER, sw1(B_HIPS)},
    };
    add_loft(s, belt, 4, 24, 2.4f, 0.51f, 0.68f, 0.76f, 0.82f, 0.0f, 0.0f, 0, 0);

    // 2. Heavy, thick double-sided woad-dyed blue wool cloak draping over shoulders to mid-thigh/knee (ALL 4 views!)
    // Asymmetric front wrap: closed high across the chest & throat, pinned at +X (viewer-left) collarbone with bronze brooch,
    // sweeping open down the front so waistcoat, tunic, satchel & sword show cleanly, and hanging full & heavy across the back!
    {
        const int nr = 14, ns = 48;
        const float thick = 0.017f;
        const float span = 2.65f; // wraps far around shoulders & upper chest
        static const float cy[14] = {
            1.445f, 1.425f, 1.400f, 1.365f, 1.320f, 1.265f, 1.200f,
            1.130f, 1.060f, 0.990f, 0.930f, 0.875f, 0.835f, 0.810f
        };
        static const float cw[14] = {
            0.095f, 0.155f, 0.215f, 0.265f, 0.295f, 0.312f, 0.324f,
            0.336f, 0.348f, 0.360f, 0.372f, 0.382f, 0.390f, 0.396f
        };
        static const float cd[14] = {
            0.092f, 0.124f, 0.146f, 0.162f, 0.174f, 0.184f, 0.194f,
            0.204f, 0.214f, 0.224f, 0.234f, 0.244f, 0.252f, 0.258f
        };
        static const float cz[14] = {
            0.012f, 0.014f, 0.016f, 0.020f, 0.026f, 0.034f, 0.044f,
            0.056f, 0.068f, 0.080f, 0.092f, 0.104f, 0.114f, 0.122f
        };
        uint32_t vstart = s->vn, istart = s->in;
        for (int i = 0; i < nr; i++) {
            float tv = (float)i / (float)(nr - 1);
            for (int j = 0; j <= ns; j++) {
                float tu = (float)j / (float)ns;
                float th = tu * 2.0f * (float)M_PI;
                int outer = (th < (float)M_PI);
                float u_arc = outer ? (th / (float)M_PI) : ((th - (float)M_PI) / (float)M_PI);
                // phi = 0 is BACK (+Z), phi = ±PI is FRONT (-Z)
                float phi = outer ? lerpf(-span, span, u_arc) : lerpf(span, -span, u_arc);
                // Front opening sweeps cleanly behind the arms so sleeves & elbows never clip through the cloak!
                float open_trim = smoothstepf(0.06f, 0.42f, tv) * 1.12f;
                // Asymmetric sweep: right side (+X, where brooch pins) drapes slightly further across upper chest
                float max_phi = span - open_trim * (phi > 0.0f ? 0.96f : 1.04f);
                phi = clampf(phi, -max_phi, max_phi);

                // Heavy sculpted wool folds running vertically down the cloak
                float fold = (sinf(phi * 6.0f + 0.4f) * 0.016f + sinf(phi * 11.0f - 0.8f) * 0.007f) * smoothstepf(0.12f, 0.95f, tv);
                float rw = cw[i] + (outer ? thick : -thick * 0.35f) + fold;
                float rd = cd[i] + (outer ? thick : -thick * 0.35f) + fold;
                float py = cy[i];
                // Subtle frayed uneven lower hem
                if (tv > 0.85f) {
                    py += 0.009f * sinf(phi * 19.0f) * smoothstepf(0.85f, 1.0f, tv);
                }
                V3 p = v3(rw * sinf(phi), py, cz[i] + rd * cosf(phi));
                V3 n = vnorm(v3(sinf(phi) * (outer ? 1.0f : -1.0f), 0.0f, cosf(phi) * (outer ? 1.0f : -1.0f)));

                // Skin weights: upper cowl on CHEST/NECK/shoulders, back & lower cape on CLOAK_01..03 for living breeze!
                SkinW sk;
                float back_m = smoothstepf(0.25f, 0.75f, cosf(phi)); // 1 on back, 0 on front
                if (tv < 0.25f) {
                    sk = shoulder_blend(p, sw2(B_CHEST, 0.75f, B_NECK, 0.25f * (1.0f - tv * 4.0f)));
                } else if (back_m > 0.35f) {
                    float ct = (tv - 0.25f) / 0.75f;
                    if (ct < 0.35f) sk = sw2(B_CHEST, 1.0f - ct / 0.35f, B_CLOAK_01, ct / 0.35f);
                    else if (ct < 0.70f) { float u = (ct - 0.35f) / 0.35f; sk = sw2(B_CLOAK_01, 1.0f - u, B_CLOAK_02, u); }
                    else { float u = (ct - 0.70f) / 0.30f; sk = sw2(B_CLOAK_02, 1.0f - u, B_CLOAK_03, u); }
                } else {
                    sk = shoulder_blend(p, sw2(B_CHEST, 0.75f, B_CLOAK_01, 0.25f * tv));
                }

                float u1 = lerpf(0.01f, 0.49f, u_arc);
                float v1 = lerpf(0.51f, 0.99f, tv);
                float ao = outer ? (0.86f + 0.14f * (0.5f + 0.5f * sinf(phi * 6.0f + 0.4f))) : 0.62f;
                surf_add_v(s, p, n, u1, v1, p.y, tv, ao, tv > 0.85f ? 0.6f : 0.2f, MAT_COAT, sk);
            }
        }
        for (int i = 0; i < nr - 1; i++) {
            for (int j = 0; j < ns; j++) {
                uint32_t a = vstart + i * (ns + 1) + j, b = a + 1, c = a + ns + 1, d = c + 1;
                surf_quad_out(s, a, b, d, c);
            }
        }
        surf_recompute_normals_range(s, vstart, istart);
    }

    // 3. Broad, flat draped front wool shawl-cowl sweeping organically into the +X bronze brooch
    {
        uint32_t vstart = s->vn, istart = s->in;
        static const V3 pts[7] = {
            {-0.155f, 1.395f, -0.020f}, {-0.095f, 1.402f, -0.098f}, {-0.022f, 1.398f, -0.118f},
            { 0.045f, 1.390f, -0.118f}, { 0.105f, 1.378f, -0.100f}, { 0.160f, 1.366f, -0.045f},
            { 0.185f, 1.355f,  0.035f}
        };
        const int ns = 14;
        for (int i = 0; i < 7; i++) {
            float tv = (float)i / 6.0f;
            V3 tang = (i == 0) ? vsub(pts[1], pts[0]) : (i == 6 ? vsub(pts[6], pts[5]) : vsub(pts[i + 1], pts[i - 1]));
            tang = vnorm(tang);
            V3 up = v3(0, 1, 0);
            V3 out = vnorm(vcross(tang, up));
            up = vnorm(vcross(out, tang));
            // Broad flat organic wool drape (tall vertical coverage, slim depth) instead of a round pipe
            float rad_h = 0.040f * (0.88f + 0.22f * sinf(tv * (float)M_PI));
            float rad_o = 0.015f;
            SkinW sk = shoulder_blend(pts[i], sw2(B_CHEST, 0.75f, B_NECK, 0.25f));
            for (int j = 0; j <= ns; j++) {
                float tu = (float)j / (float)ns;
                float th = tu * 2.0f * (float)M_PI;
                V3 p = vadd(pts[i], vadd(vmul(out, cosf(th) * rad_o), vmul(up, sinf(th) * rad_h)));
                V3 n = vnorm(vadd(vmul(out, cosf(th)), vmul(up, sinf(th))));
                surf_add_v(s, p, n, lerpf(0.06f, 0.44f, tv), lerpf(0.62f, 0.78f, tu), p.y, tv, 0.94f, 0.35f, MAT_COAT, sk);
            }
        }
        for (int i = 0; i < 6; i++) {
            for (int j = 0; j < ns; j++) {
                uint32_t a = vstart + i * (ns + 1) + j, b = a + 1, c = a + ns + 1, d = c + 1;
                surf_quad_out(s, a, c, d, b);
            }
        }
        surf_recompute_normals_range(s, vstart, istart);
    }

    // 4. Sculpted Heavy Draped Back Hood resting between the shoulders (Side & Back turnaround views!)
    {
        uint32_t vstart = s->vn, istart = s->in;
        const int nr = 8, ns = 20;
        static const float hy[8] = {1.435f, 1.448f, 1.430f, 1.385f, 1.330f, 1.275f, 1.235f, 1.215f};
        static const float hz[8] = {0.065f, 0.130f, 0.195f, 0.235f, 0.245f, 0.228f, 0.195f, 0.165f};
        static const float hw[8] = {0.118f, 0.148f, 0.156f, 0.145f, 0.122f, 0.092f, 0.054f, 0.016f};
        static const float hh[8] = {0.032f, 0.044f, 0.048f, 0.044f, 0.038f, 0.030f, 0.020f, 0.010f};
        for (int i = 0; i < nr; i++) {
            float tv = (float)i / (float)(nr - 1);
            SkinW sk = sw2(B_CHEST, 0.65f, B_CLOAK_01, 0.35f * tv);
            for (int j = 0; j <= ns; j++) {
                float tu = (float)j / (float)ns;
                float th = tu * 2.0f * (float)M_PI;
                float fold = 1.0f + 0.08f * sinf(th * 4.0f + tv * 3.0f);
                V3 p = v3(cosf(th) * hw[i] * fold, hy[i] + sinf(th) * hh[i] * fold, hz[i]);
                V3 n = vnorm(v3(cosf(th) / fmaxf(hw[i], 0.01f), sinf(th) / fmaxf(hh[i], 0.01f), 0.35f));
                surf_add_v(s, p, n, lerpf(0.05f, 0.45f, tu), lerpf(0.55f, 0.72f, tv), p.y, tv, 0.90f, 0.55f, MAT_COAT, sk);
            }
        }
        for (int i = 0; i < nr - 1; i++) {
            for (int j = 0; j < ns; j++) {
                uint32_t a = vstart + i * (ns + 1) + j, b = a + 1, c = a + ns + 1, d = c + 1;
                surf_quad_out(s, a, b, d, c);
            }
        }
        surf_recompute_normals_range(s, vstart, istart);
    }

    // 5. Weathered Antique Bronze Penannular Ring-Brooch pinned at +X (viewer-left collarbone!)
    {
        V3 bc = v3(0.118f, 1.375f, -0.132f);
        V3 bn = vnorm(v3(0.32f, 0.22f, -0.92f));
        V3 bx = vnorm(vcross(v3(0, 1, 0), bn));
        V3 by = vnorm(vcross(bn, bx));
        SkinW bsk = sw2(B_CHEST, 0.85f, B_CLAVICLE_R, 0.15f);
        const int segs = 22, tube = 10;
        const float R = 0.036f, r = 0.0068f;
        uint32_t vstart = s->vn, istart = s->in;
        for (int i = 0; i <= segs; i++) {
            float tu = (float)i / (float)segs;
            // Penannular gap (leaves tiny opening like authentic Celtic brooch)
            float phi = lerpf(0.18f, 2.0f * (float)M_PI - 0.18f, tu);
            V3 rad = vadd(vmul(bx, cosf(phi)), vmul(by, sinf(phi)));
            V3 center = vadd(bc, vmul(rad, R));
            for (int j = 0; j <= tube; j++) {
                float tv = (float)j / (float)tube;
                float th = tv * 2.0f * (float)M_PI;
                V3 dir = vadd(vmul(rad, cosf(th)), vmul(bn, sinf(th)));
                V3 p = vadd(center, vmul(dir, r));
                surf_add_v(s, p, dir, lerpf(0.92f, 0.99f, tu), lerpf(0.26f, 0.49f, tv), p.y, tv, 0.96f, 0.85f, MAT_BRASS, bsk);
            }
        }
        for (int i = 0; i < segs; i++) {
            for (int j = 0; j < tube; j++) {
                uint32_t a = vstart + i * (tube + 1) + j, b = a + 1, c = a + tube + 1, d = c + 1;
                surf_quad_out(s, a, c, d, b);
            }
        }
        // Diagonal bronze brooch pin across the ring
        V3 p0 = vsub(bc, vmul(vadd(bx, by), 0.032f));
        V3 p1 = vadd(bc, vmul(vadd(bx, by), 0.036f));
        p0 = vadd(p0, vmul(bn, 0.006f));
        p1 = vadd(p1, vmul(bn, 0.008f));
        LoftRing pin[2] = {
            {p0, 0.0045f, 0.0045f, 0.96f, 0.9f, MAT_BRASS, bsk},
            {p1, 0.0030f, 0.0030f, 0.96f, 0.9f, MAT_BRASS, bsk},
        };
        add_loft(s, pin, 2, 8, 2.0f, 0.92f, 0.99f, 0.26f, 0.49f, 0.0f, 0.0f, 1, 1);
        surf_recompute_normals_range(s, vstart, istart);
    }
}

static int save_sculpt_bin(const char *path, Surf surfs[5]) {
    FILE *f = fopen(path, "wb");
    if (!f) { perror(path); return 0; }
    const char magic[4] = {'E', 'Y', 'S', '2'};
    uint32_t sc = 5;
    fwrite(magic, 1, 4, f);
    fwrite(&sc, 4, 1, f);
    uint32_t total_v = 0, total_t = 0;
    for (int i = 0; i < 5; i++) {
        Surf *s = &surfs[i];
        uint32_t vn = s->vn, in = s->in;
        fwrite(&vn, 4, 1, f);
        fwrite(&in, 4, 1, f);

        // Compute smooth per-vertex tangents from UV1 gradients
        V3 *tan1 = (V3 *)calloc(vn, sizeof(V3));
        V3 *tan2 = (V3 *)calloc(vn, sizeof(V3));
        for (uint32_t k = 0; k + 2 < in; k += 3) {
            uint32_t i0 = s->idx[k], i1 = s->idx[k + 1], i2 = s->idx[k + 2];
            V3 e1 = vsub(s->v[i1].pos, s->v[i0].pos);
            V3 e2 = vsub(s->v[i2].pos, s->v[i0].pos);
            float du1 = s->v[i1].u1 - s->v[i0].u1, dv1 = s->v[i1].v1 - s->v[i0].v1;
            float du2 = s->v[i2].u1 - s->v[i0].u1, dv2 = s->v[i2].v1 - s->v[i0].v1;
            float det = du1 * dv2 - du2 * dv1;
            if (fabsf(det) > 1e-8f) {
                float r = 1.0f / det;
                V3 tdir = vmul(vsub(vmul(e1, dv2), vmul(e2, dv1)), r);
                V3 bdir = vmul(vsub(vmul(e2, du1), vmul(e1, du2)), r);
                tan1[i0] = vadd(tan1[i0], tdir); tan1[i1] = vadd(tan1[i1], tdir); tan1[i2] = vadd(tan1[i2], tdir);
                tan2[i0] = vadd(tan2[i0], bdir); tan2[i1] = vadd(tan2[i1], bdir); tan2[i2] = vadd(tan2[i2], bdir);
            }
        }

        // Write Structure-of-Arrays blocks for zero-copy Godot PackedArray loading
        float *pos = (float *)malloc((size_t)vn * 3 * 4);
        float *norm = (float *)malloc((size_t)vn * 3 * 4);
        float *tang = (float *)malloc((size_t)vn * 4 * 4);
        float *uv1 = (float *)malloc((size_t)vn * 2 * 4);
        float *uv2 = (float *)malloc((size_t)vn * 2 * 4);
        float *col = (float *)malloc((size_t)vn * 4 * 4);
        int32_t *bones = (int32_t *)malloc((size_t)vn * 4 * 4);
        float *weights = (float *)malloc((size_t)vn * 4 * 4);

        for (uint32_t k = 0; k < vn; k++) {
            pos[k * 3 + 0] = s->v[k].pos.x; pos[k * 3 + 1] = s->v[k].pos.y; pos[k * 3 + 2] = s->v[k].pos.z;
            V3 n = vnorm(s->v[k].norm);
            norm[k * 3 + 0] = n.x; norm[k * 3 + 1] = n.y; norm[k * 3 + 2] = n.z;
            // Gram-Schmidt orthogonalize tangent
            V3 t = vsub(tan1[k], vmul(n, vdot(n, tan1[k])));
            if (vlen(t) < 1e-5f) {
                V3 up = fabsf(n.y) < 0.9f ? v3(0, 1, 0) : v3(1, 0, 0);
                t = vcross(up, n);
            }
            t = vnorm(t);
            float sign = (vdot(vcross(n, t), tan2[k]) < 0.0f) ? -1.0f : 1.0f;
            tang[k * 4 + 0] = t.x; tang[k * 4 + 1] = t.y; tang[k * 4 + 2] = t.z; tang[k * 4 + 3] = sign;
            uv1[k * 2 + 0] = s->v[k].u1; uv1[k * 2 + 1] = s->v[k].v1;
            uv2[k * 2 + 0] = s->v[k].u2; uv2[k * 2 + 1] = s->v[k].v2;
            col[k * 4 + 0] = s->v[k].r; col[k * 4 + 1] = s->v[k].g; col[k * 4 + 2] = s->v[k].b; col[k * 4 + 3] = s->v[k].a;
            for (int j = 0; j < 4; j++) {
                bones[k * 4 + j] = s->v[k].skin.b[j];
                weights[k * 4 + j] = s->v[k].skin.w[j];
            }
        }
        fwrite(pos, 4, (size_t)vn * 3, f);
        fwrite(norm, 4, (size_t)vn * 3, f);
        fwrite(tang, 4, (size_t)vn * 4, f);
        fwrite(uv1, 4, (size_t)vn * 2, f);
        fwrite(uv2, 4, (size_t)vn * 2, f);
        fwrite(col, 4, (size_t)vn * 4, f);
        fwrite(bones, 4, (size_t)vn * 4, f);
        fwrite(weights, 4, (size_t)vn * 4, f);
        fwrite(s->idx, 4, in, f);

        free(tan1); free(tan2);
        free(pos); free(norm); free(tang); free(uv1); free(uv2); free(col); free(bones); free(weights);
        total_v += vn;
        total_t += in / 3;
        printf("  Surface %d: %u verts, %u tris\n", i, vn, in / 3);
    }
    fclose(f);
    printf("Saved %s (%u total verts, %u total tris)\n", path, total_v, total_t);
    return 1;
}

int main(int argc, char **argv) {
    const char *out_path = argc > 1 ? argv[1] : "assets/models/heroes/youth_boy_sculpt.bin";
    Surf surfs[5];
    for (int i = 0; i < 5; i++) surf_init(&surfs[i]);

    build_surface_head(&surfs[0]);
    build_surface_torso(&surfs[1]);
    build_surface_gear(&surfs[2]);
    build_surface_limbs(&surfs[3]);
    build_surface_cloak(&surfs[4]);

    save_sculpt_bin(out_path, surfs);
    for (int i = 0; i < 5; i++) surf_free(&surfs[i]);
    return 0;
}
