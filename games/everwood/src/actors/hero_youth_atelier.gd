## Sculpts the Level 1 youth (21_WINGFEATHER_YOUTH_HERO.md; the Equipment &
## Grimoire doc §2, "The Wingfeather Youth Aesthetic"): a 14-year-old Unsworn
## Wayfarer in homespun, on the same 24-bone HeroRigBuilder skeleton as every
## hero, so the shared clip library, the foot-plant IK and the sockets all work.
##
## The body is sculpted in the rig's own space, slimmer than an adult's round
## the same joints; ActorVisuals then draws the skeleton at
## HeroAppearanceResource.YOUTH_SKELETON_SCALE (a youth about 1.6 m tall). The
## head is sculpted 1.18x round the neck joint and the hands and boots 1.22x
## round the wrist and the sole (Sculpt.warp), so the youth reads from the
## 4.8 m split-screen camera without bending any bone.
##
## "Truth of Materials": nothing rubbery or inflated. Hand-worked homespun
## with real seams, folds, rolled cuffs, a patched knee and a raw-hemmed cape.
##
## The five surfaces keep HeroMeshAtelier.REGIONS' names:
##   mesh_head_heritage     a young face (soft brow planes, big eyes, a small
##                          upturned nose), cupped ears and a wind-tousled mop
##   mesh_torso_coat        the loose linen shirt, the neck, and the breeches' seat
##   mesh_pauldrons_tabard  the leather braces crossed at the back, and the
##                          Fellowship-coloured neckerchief knotted at the throat
##   mesh_limbs_boots       rolled sleeves and bare forearms, big bare hands,
##                          cuffed breeches with a patched knee, striped
##                          stockings and turned-down boots
##   mesh_belt_cloak        the belt and its pouch, the hood folded round the
##                          shoulders, and the short half-cape on Cloak_01..03
class_name HeroYouthAtelier
extends RefCounted

const B = HeroRigBuilder.Bone
## The head scales round the middle of the face, so it grows up and out more than down onto the neck.
const HEAD_PIVOT: Vector3 = Vector3(0.0, 1.52, -0.01)
## The shirt, hips to shoulders: (height, half-width, half-depth, centre z).
const SHIRT_RINGS: Array[Vector4] = [
	Vector4(0.94, 0.15, 0.112, 0.0), Vector4(1.02, 0.146, 0.11, -0.004), Vector4(1.1, 0.15, 0.112, -0.007), Vector4(1.18, 0.16, 0.116, -0.01),
	Vector4(1.26, 0.172, 0.12, -0.011), Vector4(1.33, 0.17, 0.116, -0.008), Vector4(1.38, 0.138, 0.096, -0.003), Vector4(1.408, 0.066, 0.062, 0.004),
]
## The cape's hem height (rig space), lifted in raw dags.
const CAPE_HEM: float = 1.0
## Pre-sculpted skinned binary mesh & PBR textures for the Level 1 boy youth (built from youth.glb).
const BOY_SCULPT_PATH: String = "res://assets/models/heroes/youth_boy_sculpt.bin"
const BOY_SWORD_PATH: String = "res://assets/models/heroes/youth_boy_sword.bin"
const BOY_GLB_ALBEDO_PATH: String = "res://assets/textures/heroes/youth_glb_albedo.jpg"
const BOY_GLB_NORMAL_PATH: String = "res://assets/textures/heroes/youth_glb_normal.jpg"
const BOY_GLB_ORM_PATH: String = "res://assets/textures/heroes/youth_glb_orm.jpg"
const BOY_ALBEDO_PATH: String = "res://assets/textures/heroes/youth_albedo.png"
const BOY_NORMAL_PATH: String = "res://assets/textures/heroes/youth_normal.png"
const BOY_ROUGH_PATH: String = "res://assets/textures/heroes/youth_roughness.png"
const SURFACE_NAMES: Array[StringName] = [
	&"mesh_head_heritage", &"mesh_torso_coat", &"mesh_pauldrons_tabard", &"mesh_limbs_boots", &"mesh_belt_cloak",
]

static var _boy_sculpt_cache: Array[ArrayMesh] = []
static var _boy_sword_cache: ArrayMesh = null
static var _boy_tex_cache: Dictionary = {}


static func has_boy_glb_textures() -> bool:
	return FileAccess.file_exists(BOY_GLB_ALBEDO_PATH) and FileAccess.file_exists(BOY_GLB_NORMAL_PATH) and FileAccess.file_exists(BOY_GLB_ORM_PATH)


static func has_boy_sculpt() -> bool:
	return FileAccess.file_exists(BOY_SCULPT_PATH) and (has_boy_glb_textures() or FileAccess.file_exists(BOY_ALBEDO_PATH))


## Loads the boy youth PBR texture set (albedo, tangent normal, ORM/roughness) once and caches it.
static func boy_sculpt_textures() -> Dictionary:
	if not _boy_tex_cache.is_empty():
		return _boy_tex_cache
	var use_glb: bool = has_boy_glb_textures()
	var entries: Array = [
		[&"albedo", BOY_GLB_ALBEDO_PATH if use_glb else BOY_ALBEDO_PATH],
		[&"normal", BOY_GLB_NORMAL_PATH if use_glb else BOY_NORMAL_PATH],
		[&"roughness", BOY_GLB_ORM_PATH if use_glb else BOY_ROUGH_PATH],
	]
	for entry: Array in entries:
		var abs_path: String = ProjectSettings.globalize_path(String(entry[1]))
		var img: Image = Image.load_from_file(abs_path)
		if img != null and not img.is_empty():
			img.generate_mipmaps()
			_boy_tex_cache[entry[0]] = ImageTexture.create_from_image(img)
	_boy_tex_cache[&"is_gltf_orm"] = use_glb
	return _boy_tex_cache


## Loads the 5 pre-sculpted SoA skinned surfaces from youth_boy_sculpt.bin (EYS2 format) in ~3 ms.
static func load_boy_sculpt() -> Array[ArrayMesh]:
	if not _boy_sculpt_cache.is_empty():
		return _boy_sculpt_cache
	_boy_sculpt_cache = _read_eys2_surfaces(BOY_SCULPT_PATH, 5, SURFACE_NAMES)
	return _boy_sculpt_cache


## Loads the separate carved wooden hip-sword mesh (skinned to Hips) so combat can hide it when attacking.
static func load_boy_hip_sword() -> ArrayMesh:
	if _boy_sword_cache != null:
		return _boy_sword_cache
	if not FileAccess.file_exists(BOY_SWORD_PATH):
		return null
	var list: Array[ArrayMesh] = _read_eys2_surfaces(BOY_SWORD_PATH, 1, [&"mesh_hip_sword"])
	if not list.is_empty():
		_boy_sword_cache = list[0]
	return _boy_sword_cache


static func _read_eys2_surfaces(path: String, expected_count: int, names: Array[StringName]) -> Array[ArrayMesh]:
	var f: FileAccess = FileAccess.open(path, FileAccess.READ)
	if f == null:
		return []
	var magic: PackedByteArray = f.get_buffer(4)
	if magic.get_string_from_ascii() != "EYS2":
		return []
	var surf_count: int = f.get_32()
	if surf_count != expected_count:
		return []
	var result: Array[ArrayMesh] = []
	for s_idx: int in surf_count:
		var vn: int = f.get_32()
		var idx_n: int = f.get_32()
		var arrays: Array = []
		arrays.resize(Mesh.ARRAY_MAX)
		arrays[Mesh.ARRAY_VERTEX] = f.get_buffer(vn * 12).to_vector3_array()
		arrays[Mesh.ARRAY_NORMAL] = f.get_buffer(vn * 12).to_vector3_array()
		arrays[Mesh.ARRAY_TANGENT] = f.get_buffer(vn * 16).to_float32_array()
		arrays[Mesh.ARRAY_TEX_UV] = f.get_buffer(vn * 8).to_vector2_array()
		arrays[Mesh.ARRAY_TEX_UV2] = f.get_buffer(vn * 8).to_vector2_array()
		arrays[Mesh.ARRAY_COLOR] = f.get_buffer(vn * 16).to_color_array()
		arrays[Mesh.ARRAY_BONES] = f.get_buffer(vn * 16).to_int32_array()
		arrays[Mesh.ARRAY_WEIGHTS] = f.get_buffer(vn * 16).to_float32_array()
		arrays[Mesh.ARRAY_INDEX] = f.get_buffer(idx_n * 4).to_int32_array()
		var mesh: ArrayMesh = ArrayMesh.new()
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
		if s_idx < names.size():
			mesh.surface_set_name(0, String(names[s_idx]))
		result.append(mesh)
	return result


## The youth's five skinned surfaces, in HeroMeshAtelier.REGIONS order.
static func build_surfaces(look: HeroAppearanceResource) -> Array[ArrayMesh]:
	if not is_girl(look) and has_boy_sculpt():
		var sculpted: Array[ArrayMesh] = load_boy_sculpt()
		if sculpted.size() == 5:
			return sculpted
	return [_head(look), _torso(), _braces_scarf(look), _limbs(look), _belt_cape()]


# --- Helpers ---------------------------------------------------------------------

static func _r(c: Vector3, w: float, d: float, bones: Dictionary, m: float, extra: Dictionary = {}) -> Dictionary:
	return HeroMeshAtelier._r(c, w, d, bones, m, extra)


static func _w(pairs: Array) -> Dictionary:
	return HeroMeshAtelier._w(pairs)


static func _loft(s: HeroMeshAtelier.Sculpt, control: Array[Dictionary], options: Dictionary = {}) -> void:
	HeroMeshAtelier._loft(s, control, options)


## Scales every vertex round `pivot` by `k` (per axis).
static func scale_about(pivot: Vector3, k: Vector3) -> Callable:
	return func(p: Vector3) -> Vector3: return pivot + (p - pivot) * k


## The head's warp: the youth's 1.18x cranium, keeping natural oval-heart facial proportions.
static func head_warp() -> Callable:
	var k: float = HeroAppearanceResource.YOUTH_HEAD_SCALE
	return scale_about(HEAD_PIVOT, Vector3(k, k, k))


## The shirt at a height: Vector3(half-width, half-depth, centre z).
static func shirt_at(y: float) -> Vector3:
	var below: Vector4 = SHIRT_RINGS[0]
	for ring: Vector4 in SHIRT_RINGS:
		if ring.x >= y:
			var u: float = 0.0 if is_equal_approx(ring.x, below.x) else clampf((y - below.x) / (ring.x - below.x), 0.0, 1.0)
			return Vector3(lerpf(below.y, ring.y, u), lerpf(below.z, ring.z, u), lerpf(below.w, ring.w, u))
		below = ring
	return Vector3(below.y, below.z, below.w)


## A point `out` metres off the shirt at a height, `angle` round from the front (+ toward the youth's right, PI the back).
static func shirt_point(y: float, angle: float, out: float) -> Vector3:
	var at: Vector3 = shirt_at(y)
	return Vector3(sin(angle) * (at.x + out), y, at.z - cos(angle) * (at.y + out))


# --- The head ---------------------------------------------------------------------

static func _head(look: HeroAppearanceResource) -> ArrayMesh:
	var s: HeroMeshAtelier.Sculpt = HeroMeshAtelier.Sculpt.new(true)
	var head: Dictionary = _w([B.HEAD, 1.0])
	var warp: Callable = head_warp()
	var girl: bool = is_girl(look)
	s.warp = warp
	# Youth maquette face (ground-truth turnaround sheet):
	# Taller-than-wide skeletal silhouette:
	# - Planed, narrower temples above a distinct supraorbital brow ridge
	# - Deeply recessed orbital sockets casting natural shadow over the eyelids
	# - Sculpted zygomatic cheekbones flaring at the arch, tapering into buccal cheek hollows
	# - Defined mandibular jaw angle sloping down to a distinct rounded-square chin
	# - Low normal proxy blend (0.15) so light reads every skeletal plane cleanly.
	var jaw_narrow: float = 0.14 if girl else 0.08
	var planes_fn: Callable = func(theta: float, _t: float, p: Vector3) -> Vector3:
		var front_dir: float = maxf(0.0, -sin(theta))
		var front: float = smoothstep(0.16, 0.80, front_dir)
		# Crisp planar temple bevels above the brow crest.
		var temple: float = smoothstep(1.624, 1.685, p.y) * smoothstep(0.072, 0.110, absf(p.x))
		# Strong supraorbital brow ridge overhanging recessed orbital eye sockets.
		var brow: float = exp(-pow((p.y - 1.635) / 0.013, 2.0)) * exp(-pow(p.x / 0.082, 4.0)) * front
		var socket: float = exp(-pow((p.y - 1.598) / 0.017, 2.0)) * exp(-pow((absf(p.x) - 0.040) / 0.023, 2.0)) * front
		# Continuous sculpted nasal bridge connecting the brow cleanly to the nose tip.
		var nose_bridge: float = exp(-pow(p.x / 0.014, 2.0)) * smoothstep(1.624, 1.588, p.y) * smoothstep(1.560, 1.576, p.y) * front
		# Broad sculpted malar cheekbone plane tapering into subtle buccal cheek hollows.
		var malar: float = exp(-pow((p.y - 1.576) / 0.019, 2.0)) * exp(-pow((absf(p.x) - 0.062) / 0.036, 2.0)) * smoothstep(0.08, 0.58, front_dir)
		var buccal: float = exp(-pow((p.y - 1.546) / 0.017, 2.0)) * exp(-pow((absf(p.x) - 0.062) / 0.025, 2.0)) * front
		# Defined mandibular jaw corner (gonion) + mental crease + forward-sculpted chin boss.
		var gonion: float = exp(-pow((p.y - 1.528) / 0.015, 2.0)) * exp(-pow((absf(p.x) - 0.074) / 0.024, 2.0)) * smoothstep(-0.20, 0.40, front_dir)
		var mental_crease: float = exp(-pow((p.y - 1.514) / 0.007, 2.0)) * exp(-pow(p.x / 0.030, 4.0)) * front
		var chin: float = exp(-pow((p.y - 1.508) / 0.013, 2.0)) * exp(-pow(p.x / 0.028, 4.0)) * front
		var jaw: float = 1.0 - smoothstep(1.500, 1.542, p.y)
		var moved: Vector3 = p + Vector3(
			signf(p.x) * (0.002 * malar - 0.011 * temple - 0.006 * buccal + 0.008 * gonion),
			0.0,
			-0.016 * brow + 0.027 * socket - 0.021 * nose_bridge - 0.014 * malar + 0.009 * buccal + 0.007 * mental_crease - 0.024 * chin
		)
		moved.x *= 1.0 - jaw_narrow * jaw
		return moved
	_loft(s, [
		# Submental jaw-underside shelf sits above the slender neck (same c.z = -0.012 as ring[1] for clean tangents)
		# so the chin and jawline overhang cleanly and cast shadow onto the neck below.
		_r(Vector3(0.0, 1.500, -0.012), 0.042, 0.046, _w([B.NECK, 0.65, B.HEAD, 0.35]), HeroMeshAtelier.MAT_FACE, {"ao": 0.40}),
		_r(Vector3(0.0, 1.508, -0.012), 0.062, 0.090, _w([B.NECK, 0.15, B.HEAD, 0.85]), HeroMeshAtelier.MAT_FACE, {"ao": 0.72}),
		_r(Vector3(0.0, 1.528, -0.012), 0.088, 0.114, head, HeroMeshAtelier.MAT_FACE),
		_r(Vector3(0.0, 1.554, -0.010), 0.108, 0.126, head, HeroMeshAtelier.MAT_FACE),
		_r(Vector3(0.0, 1.584, -0.007), 0.122, 0.136, head, HeroMeshAtelier.MAT_FACE),
		_r(Vector3(0.0, 1.616, -0.003), 0.131, 0.140, head, HeroMeshAtelier.MAT_FACE),
		_r(Vector3(0.0, 1.644, 0.001), 0.134, 0.140, head, HeroMeshAtelier.MAT_FACE),
		_r(Vector3(0.0, 1.680, 0.006), 0.118, 0.136, head, HeroMeshAtelier.MAT_FACE),
		_r(Vector3(0.0, 1.716, 0.011), 0.100, 0.126, head, HeroMeshAtelier.MAT_FACE),
		_r(Vector3(0.0, 1.748, 0.014), 0.074, 0.094, head, HeroMeshAtelier.MAT_FACE),
		_r(Vector3(0.0, 1.772, 0.014), 0.024, 0.028, head, HeroMeshAtelier.MAT_FACE),
	], {"n": 2.30, "cap_end": true, "sides": 36, "subdiv": 3, "proxy": 0.16, "offset_fn": planes_fn, "face_zones": true})
	# Sculpted clay nose tip + nostril wings seamlessly meeting the integrated continuous bridge.
	HeroMeshAtelier._ellipsoid(s, Vector3(0.0, 1.568, -0.147), Vector3(0.0125, 0.0095, 0.0115), head, HeroMeshAtelier.MAT_FACE, Vector3.FORWARD, {"g": 0.25},
		{"face_zones": true, "proxy": 0.35, "sides": 16, "subdiv": 2})
	for nostril_side: float in [-1.0, 1.0]:
		HeroMeshAtelier._ellipsoid(s, Vector3(nostril_side * 0.0105, 1.564, -0.141), Vector3(0.0065, 0.005, 0.0065), head, HeroMeshAtelier.MAT_FACE,
			Vector3.FORWARD, {"ao": 0.80}, {"face_zones": true, "proxy": 0.35})
	# Warm, expressive closed smile seated cleanly above the mental crease and sculpted chin.
	var lip: Dictionary = _w([B.HEAD, 0.6, B.JAW_BEARD, 0.4])
	var mouth: Array[Dictionary] = []
	for index: int in 9:
		var u: float = lerpf(-1.0, 1.0, float(index) / 8.0)
		var x: float = u * 0.028
		var depth: float = -0.124 * sqrt(maxf(0.0, 1.0 - pow(x / 0.095, 2.0))) - 0.008
		var thick: float = 0.0023 * (1.0 - 0.42 * u * u)
		var grin_tilt: float = -0.0008 * u
		mouth.append(_r(Vector3(x, 1.525 + 0.008 * u * u + grin_tilt, depth), thick, thick * 0.9, lip, HeroMeshAtelier.MAT_LIP, {"ao": 0.68}))
	_loft(s, mouth, {"sides": 8, "subdiv": 2, "cap_start": true, "cap_end": true, "side": Vector3.UP})
	for side: float in [-1.0, 1.0]:
		_ear(s, side, head)
		_youth_eye(s, side, head)
	if girl:
		_hair_braided(s)
	else:
		_hair_mop(s)
	return s.commit(&"mesh_head_heritage")


## Large, warm, soulful clay maquette eye (ground-truth front portrait):
## set snugly inside the orbital socket with curved ivory sclera, a full warm-amber iris,
## dark pupil, crisp upper lash line, sculpted clay eyelids, and thick sculpted clay eyebrows
## seated clearly proud on the brow ridge (-0.151).
static func _youth_eye(s: HeroMeshAtelier.Sculpt, side: float, head: Dictionary) -> void:
	var ex: float = side * 0.044
	var ey: float = 1.598
	var ez: float = -0.128
	# Ivory sclera curved cleanly inside the orbital socket.
	_loft(s, [
		_r(Vector3(ex - side * 0.022, ey - 0.001, ez + 0.006), 0.003, 0.003, head, HeroMeshAtelier.MAT_SCLERA),
		_r(Vector3(ex - side * 0.011, ey + 0.0005, ez + 0.001), 0.008, 0.013, head, HeroMeshAtelier.MAT_SCLERA),
		_r(Vector3(ex, ey + 0.001, ez - 0.0015), 0.009, 0.0155, head, HeroMeshAtelier.MAT_SCLERA),
		_r(Vector3(ex + side * 0.012, ey + 0.0015, ez + 0.002), 0.008, 0.0125, head, HeroMeshAtelier.MAT_SCLERA),
		_r(Vector3(ex + side * 0.022, ey + 0.001, ez + 0.009), 0.003, 0.003, head, HeroMeshAtelier.MAT_SCLERA),
	], {"sides": 12, "subdiv": 2, "cap_start": true, "cap_end": true, "side": Vector3.FORWARD})
	# Full warm amber-brown iris and dark pupil facing straight forward cleanly inside the lids.
	HeroMeshAtelier._ellipsoid(s, Vector3(ex, ey + 0.0005, ez - 0.0085), Vector3(0.0122, 0.0128, 0.0032), head, HeroMeshAtelier.MAT_IRIS, Vector3.FORWARD)
	HeroMeshAtelier._ellipsoid(s, Vector3(ex, ey + 0.0005, ez - 0.0114), Vector3(0.006, 0.0064, 0.0016), head, HeroMeshAtelier.MAT_EYE, Vector3.FORWARD)
	# Crisp dark upper lash rim tucked directly underneath the upper clay eyelid fold.
	_loft(s, [
		_r(Vector3(ex - side * 0.022, ey + 0.001, ez + 0.004), 0.0022, 0.0022, head, HeroMeshAtelier.MAT_HAIR),
		_r(Vector3(ex - side * 0.010, ey + 0.012, ez - 0.005), 0.0028, 0.0032, head, HeroMeshAtelier.MAT_HAIR),
		_r(Vector3(ex + side * 0.002, ey + 0.0135, ez - 0.007), 0.003, 0.0034, head, HeroMeshAtelier.MAT_HAIR),
		_r(Vector3(ex + side * 0.014, ey + 0.010, ez - 0.0025), 0.0026, 0.003, head, HeroMeshAtelier.MAT_HAIR),
		_r(Vector3(ex + side * 0.023, ey + 0.002, ez + 0.007), 0.002, 0.0022, head, HeroMeshAtelier.MAT_HAIR),
	], {"sides": 6, "subdiv": 2, "cap_start": true, "cap_end": true, "side": Vector3.UP})
	# Sculpted clay upper eyelid fold (wrapping clearly over the eyeball and lash rim).
	_loft(s, [
		_r(Vector3(ex - side * 0.023, ey + 0.003, ez + 0.004), 0.0036, 0.004, head, HeroMeshAtelier.MAT_FACE, {"ao": 0.78}),
		_r(Vector3(ex - side * 0.010, ey + 0.0145, ez - 0.0055), 0.0052, 0.006, head, HeroMeshAtelier.MAT_FACE, {"g": 0.25}),
		_r(Vector3(ex + side * 0.003, ey + 0.016, ez - 0.0075), 0.0054, 0.0062, head, HeroMeshAtelier.MAT_FACE, {"g": 0.3}),
		_r(Vector3(ex + side * 0.016, ey + 0.012, ez - 0.0025), 0.0046, 0.0054, head, HeroMeshAtelier.MAT_FACE, {"g": 0.2}),
		_r(Vector3(ex + side * 0.025, ey + 0.003, ez + 0.007), 0.003, 0.0034, head, HeroMeshAtelier.MAT_FACE, {"ao": 0.8}),
	], {"sides": 10, "subdiv": 2, "cap_start": true, "cap_end": true, "side": Vector3.UP, "proxy": 0.35, "face_zones": true})
	# Sculpted clay lower eyelid cushion.
	_loft(s, [
		_r(Vector3(ex - side * 0.020, ey - 0.006, ez + 0.004), 0.0028, 0.0034, head, HeroMeshAtelier.MAT_FACE, {"ao": 0.82}),
		_r(Vector3(ex, ey - 0.012, ez - 0.0055), 0.0038, 0.0048, head, HeroMeshAtelier.MAT_FACE, {"g": 0.25}),
		_r(Vector3(ex + side * 0.021, ey - 0.005, ez + 0.006), 0.0028, 0.0034, head, HeroMeshAtelier.MAT_FACE, {"ao": 0.82}),
	], {"sides": 8, "subdiv": 2, "cap_start": true, "cap_end": true, "side": Vector3.UP, "proxy": 0.35, "face_zones": true})
	# Thick, expressive sculpted clay eyebrow sitting proud on the brow ridge (-0.151..-0.132) clearly below the bangs!
	var asym_brow: float = 0.0018 if side < 0.0 else 0.0
	_loft(s, [
		_r(Vector3(side * 0.018, ey + 0.032 + asym_brow, -0.150), 0.0065, 0.0065, head, HeroMeshAtelier.MAT_HAIR, {"ao": 0.82}),
		_r(Vector3(side * 0.044, ey + 0.036 + asym_brow, -0.146), 0.0060, 0.0060, head, HeroMeshAtelier.MAT_HAIR, {"g": 0.2}),
		_r(Vector3(side * 0.068, ey + 0.031, -0.132), 0.0040, 0.0045, head, HeroMeshAtelier.MAT_HAIR, {"ao": 0.85}),
	], {"subdiv": 3, "sides": 8, "cap_start": true, "cap_end": true, "side": Vector3.UP, "proxy": 0.3})


## A cupped, shaped ear sitting neatly at eye-to-nose height behind the temple hair locks.
static func _ear(s: HeroMeshAtelier.Sculpt, side: float, head: Dictionary) -> void:
	var at: Vector3 = Vector3(side * 0.131, 1.596, 0.008)
	var rim: Array[Dictionary] = []
	for index: int in 9:
		var a: float = lerpf(-0.4, PI * 1.25, float(index) / 8.0)
		var p: Vector3 = at + Vector3(side * 0.010 * (0.5 + 0.5 * sin(a)), cos(a) * 0.030 + 0.004, -sin(a) * 0.019 + 0.004)
		rim.append(_r(p, 0.0075, 0.0055, head, HeroMeshAtelier.MAT_FACE, {"g": 0.35}))
	_loft(s, rim, {"sides": 7, "subdiv": 2, "cap_start": true, "cap_end": true, "side": Vector3.RIGHT * side, "face_zones": true, "proxy": 0.3})
	HeroMeshAtelier._ellipsoid(s, at + Vector3(side * 0.003, -0.025, 0.005), Vector3(0.0075, 0.010, 0.0085), head, HeroMeshAtelier.MAT_FACE, Vector3.RIGHT * side,
		{}, {"face_zones": true, "proxy": 0.3})
	HeroMeshAtelier._ellipsoid(s, at + Vector3(side * 0.002, 0.002, 0.003), Vector3(0.004, 0.018, 0.012), head, HeroMeshAtelier.MAT_FACE, Vector3.RIGHT * side,
		{"ao": 0.35}, {"face_zones": true})


## The youth's satchel hanger (docs/26 §3: nothing floats): two short leather straps
## from the belt down over the outside of the hip to the bag's top. `bag_in_body` is
## the bag's place in the body's rest space (the socket bone's rest times the bag's
## own transform), so the straps meet the belt and the bag in any seat. Built in the
## bag's own space, a child of the bag.
static func build_satchel_hanger(material: Material, bag_in_body: Transform3D) -> MeshInstance3D:
	var to_bag: Transform3D = bag_in_body.affine_inverse()
	var s: HeroMeshAtelier.Sculpt = HeroMeshAtelier.Sculpt.new(false)
	var leather: float = HeroMeshAtelier.MAT_LEATHER
	var side: Vector3 = (to_bag.basis * Vector3.RIGHT).normalized()
	for along: float in [-0.055, 0.035]:
		var top: Vector3 = bag_in_body * Vector3(0.028, 0.004, along)
		var out: float = signf(top.x)
		# Where the belt passes at this depth (its half-widths 0.172 across and 0.13 deep), a little proud of it.
		var z: float = clampf(top.z, -0.11, 0.11)
		var belt_x: float = BELT_HALF_WIDTH * sqrt(maxf(0.0, 1.0 - pow(z / BELT_HALF_DEPTH, 2.0))) + 0.006
		var belt: Vector3 = Vector3(out * belt_x, BELT_Y, z)
		# Bowed out over the hip, so the strap lies on the breeches instead of sinking into them.
		var mid: Vector3 = belt.lerp(top, 0.5) + Vector3(out * 0.014, 0.0, 0.0)
		var path: Array[Vector3] = [belt + Vector3(0.0, 0.012, 0.0), belt, mid, top, top + Vector3(0.0, -0.012, 0.0)]
		var rings: Array[Dictionary] = []
		for point: Vector3 in path:
			rings.append(_r(to_bag * point, 0.004, 0.011, {}, leather, {"g": 0.6}))
		_loft(s, rings, {"sides": 8, "subdiv": 2, "cap_start": true, "cap_end": true, "side": side})
	var hanger: MeshInstance3D = MeshInstance3D.new()
	hanger.name = "Hanger"
	hanger.mesh = s.commit(&"satchel_hanger")
	hanger.material_override = material
	hanger.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return hanger


## Whether this youth is the girl (HeroAppearanceResource.youth_style).
static func is_girl(look: HeroAppearanceResource) -> bool:
	return look.youth_style == HeroAppearanceResource.YOUTH_GIRL


## The hair's cap: a mass over the crown and down the nape, its hairline low over
## a fuller fringe (docs/26 §4: the forehead framed, never a bare dome).
## The belt round the breeches: its height and half-widths (the satchel hanger meets it).
const BELT_Y: float = 0.97
const BELT_HALF_WIDTH: float = 0.172
const BELT_HALF_DEPTH: float = 0.13
## The hair's side hairline: at the top of the ears.
const HAIRLINE_SIDES: float = 1.585


static func _hair_cap(s: HeroMeshAtelier.Sculpt, front_hairline: float, nape: float) -> void:
	var head: Dictionary = _w([B.HEAD, 1.0])
	var hair: float = HeroMeshAtelier.MAT_HAIR
	# The hairline follows the head round: high over the forehead, at the top of the
	# ears at the sides, down to the nape at the back. Below it the cap tucks well inside
	# the head and jaw, so no hair ever shows through the cheeks, jaw or neck.
	var cap_fn: Callable = func(theta: float, _t: float, p: Vector3) -> Vector3:
		var front: float = smoothstep(0.3, 0.8, maxf(0.0, -sin(theta)))
		# The back starts right behind the ears, so the hair comes down behind them, not just at the nape.
		var back: float = smoothstep(0.0, 0.55, maxf(0.0, sin(theta)))
		var hairline: float = lerpf(lerpf(HAIRLINE_SIDES, front_hairline, front), nape, back)
		if p.y >= hairline:
			return p
		var tuck: float = smoothstep(hairline, hairline - 0.015, p.y)
		return Vector3(p.x * (1.0 - 0.3 * tuck), p.y, lerpf(p.z, p.z * 0.45, tuck))
	_loft(s, [
		# Tall, compact sculpted hair cap hugging the oval cranium cleanly from nape to crown without widening the sides.
		_r(Vector3(0.0, nape + 0.02, 0.015), 0.104, 0.114, head, hair, {"ao": 0.52}),
		_r(Vector3(0.0, 1.552, 0.014), 0.116, 0.140, head, hair, {"ao": 0.62}),
		_r(Vector3(0.0, 1.596, 0.010), 0.128, 0.150, head, hair, {"ao": 0.72}),
		_r(Vector3(0.0, 1.638, 0.008), 0.130, 0.152, head, hair),
		_r(Vector3(0.0, 1.680, 0.008), 0.124, 0.150, head, hair),
		_r(Vector3(0.0, 1.720, 0.012), 0.110, 0.138, head, hair),
		_r(Vector3(0.0, 1.754, 0.015), 0.088, 0.112, head, hair),
		_r(Vector3(0.0, 1.778, 0.015), 0.054, 0.068, head, hair),
		_r(Vector3(0.0, 1.792, 0.015), 0.016, 0.018, head, hair),
	], {"n": 2.15, "cap_start": true, "cap_end": true, "sides": 24, "subdiv": 2, "proxy": 0.45, "offset_fn": cap_fn})


## The boy's sculpted wind-tousled clay hair (ground-truth front portrait):
## chunky, overlapping hand-sculpted clay locks giving strong vertical crown height over a compact
## silhouette (narrower than tall), asymmetrical parted forehead bangs above the brows,
## compact temple-hugging side curls around the ears, and layered occipital locks.
static func _hair_mop(s: HeroMeshAtelier.Sculpt) -> void:
	var head: Dictionary = _w([B.HEAD, 1.0])
	_hair_cap(s, 1.688, 1.525)
	# Each curved lock: [control_points (root, mid, tip), widths (w0, w1, w2)]
	var curved_locks: Array[Array] = [
		# Parted asymmetrical forehead bangs: chunky layered clay locks framing the brow & temples cleanly.
		[[Vector3(0.064, 1.718, -0.096), Vector3(0.094, 1.682, -0.106), Vector3(0.110, 1.638, -0.088)], [0.036, 0.026, 0.006]],
		[[Vector3(0.044, 1.728, -0.108), Vector3(0.020, 1.688, -0.132), Vector3(-0.004, 1.644, -0.136)], [0.040, 0.030, 0.007]],
		[[Vector3(0.018, 1.732, -0.112), Vector3(-0.012, 1.690, -0.134), Vector3(-0.038, 1.642, -0.132)], [0.040, 0.030, 0.007]],
		[[Vector3(-0.014, 1.730, -0.114), Vector3(-0.046, 1.690, -0.128), Vector3(-0.072, 1.648, -0.118)], [0.038, 0.028, 0.006]],
		[[Vector3(-0.046, 1.722, -0.106), Vector3(-0.078, 1.682, -0.110), Vector3(-0.102, 1.642, -0.092)], [0.036, 0.026, 0.006]],
		[[Vector3(-0.076, 1.708, -0.090), Vector3(-0.102, 1.670, -0.086), Vector3(-0.116, 1.630, -0.068)], [0.034, 0.024, 0.005]],
		# Layered tousled crown locks sweeping asymmetrically with pointed wind-tousled tips (max y = 1.808 -> 1.860 warped).
		[[Vector3(0.026, 1.758, -0.056), Vector3(-0.002, 1.796, -0.036), Vector3(-0.044, 1.808, -0.014)], [0.044, 0.028, 0.004]],
		[[Vector3(-0.018, 1.762, -0.036), Vector3(-0.052, 1.796, -0.014), Vector3(-0.088, 1.800, 0.008)], [0.042, 0.027, 0.004]],
		[[Vector3(0.046, 1.756, -0.044), Vector3(0.072, 1.788, -0.022), Vector3(0.098, 1.792, 0.002)], [0.040, 0.026, 0.004]],
		[[Vector3(-0.044, 1.748, -0.014), Vector3(-0.082, 1.774, 0.004), Vector3(-0.114, 1.772, 0.024)], [0.038, 0.025, 0.004]],
		[[Vector3(0.054, 1.744, -0.012), Vector3(0.088, 1.768, 0.006), Vector3(0.114, 1.766, 0.024)], [0.038, 0.025, 0.004]],
		[[Vector3(0.008, 1.766, 0.022), Vector3(-0.016, 1.794, 0.052), Vector3(-0.046, 1.796, 0.086)], [0.044, 0.028, 0.004]],
		[[Vector3(0.036, 1.758, 0.028), Vector3(0.056, 1.786, 0.058), Vector3(0.076, 1.784, 0.088)], [0.040, 0.026, 0.004]],
		# Compact temple-hugging side curls framing cleanly above/behind the ears (no stray neck spikes).
		[[Vector3(0.100, 1.706, -0.048), Vector3(0.120, 1.674, -0.058), Vector3(0.124, 1.640, -0.046)], [0.032, 0.022, 0.004]],
		[[Vector3(-0.100, 1.706, -0.048), Vector3(-0.120, 1.674, -0.058), Vector3(-0.124, 1.640, -0.046)], [0.032, 0.022, 0.004]],
		[[Vector3(0.104, 1.698, -0.032), Vector3(0.126, 1.682, -0.020), Vector3(0.138, 1.666, -0.004)], [0.032, 0.022, 0.004]],
		[[Vector3(0.112, 1.666, -0.006), Vector3(0.128, 1.642, 0.006), Vector3(0.136, 1.622, 0.022)], [0.034, 0.023, 0.004]],
		[[Vector3(0.110, 1.628, 0.034), Vector3(0.118, 1.600, 0.048), Vector3(0.124, 1.576, 0.058)], [0.034, 0.022, 0.004]],
		[[Vector3(-0.104, 1.698, -0.032), Vector3(-0.126, 1.682, -0.020), Vector3(-0.138, 1.666, -0.004)], [0.032, 0.022, 0.004]],
		[[Vector3(-0.112, 1.666, -0.006), Vector3(-0.128, 1.642, 0.006), Vector3(-0.136, 1.622, 0.022)], [0.034, 0.023, 0.004]],
		[[Vector3(-0.110, 1.628, 0.034), Vector3(-0.118, 1.600, 0.048), Vector3(-0.124, 1.576, 0.058)], [0.034, 0.022, 0.004]],
		# Upper occipital & nape shingled locks on the back of the skull.
		[[Vector3(0.0, 1.720, 0.116), Vector3(0.0, 1.678, 0.148), Vector3(0.0, 1.634, 0.164)], [0.046, 0.032, 0.007]],
		[[Vector3(0.062, 1.712, 0.100), Vector3(0.080, 1.670, 0.130), Vector3(0.094, 1.630, 0.144)], [0.042, 0.029, 0.006]],
		[[Vector3(-0.062, 1.712, 0.100), Vector3(-0.080, 1.670, 0.130), Vector3(-0.094, 1.630, 0.144)], [0.042, 0.029, 0.006]],
		[[Vector3(0.0, 1.628, 0.138), Vector3(0.0, 1.580, 0.154), Vector3(0.0, 1.538, 0.160)], [0.046, 0.032, 0.007]],
		[[Vector3(0.068, 1.628, 0.120), Vector3(0.084, 1.582, 0.136), Vector3(0.094, 1.542, 0.140)], [0.042, 0.028, 0.006]],
		[[Vector3(-0.068, 1.628, 0.120), Vector3(-0.084, 1.582, 0.136), Vector3(-0.094, 1.542, 0.140)], [0.042, 0.028, 0.006]],
	]
	for lock_spec: Array in curved_locks:
		_curved_lock(s, lock_spec[0], lock_spec[1], head)


## Lofts a smooth, curved S-swept clay hair lock through 3 control points [root, mid, tip]
## with chunky clay cross-sections and deep root ambient occlusion for tactile maquette depth.
static func _curved_lock(s: HeroMeshAtelier.Sculpt, pts: Array, widths: Array, bones: Dictionary) -> void:
	var p0: Vector3 = pts[0]
	var p1: Vector3 = pts[1]
	var p2: Vector3 = pts[2]
	var chord: Vector3 = (p2 - p0).normalized()
	var outward: Vector3 = (p1 - Vector3(0.0, 1.64, 0.0)).normalized()
	var across: Vector3 = outward.cross(chord)
	if across.length() < 0.2:
		across = Vector3.RIGHT
	across = across.normalized()
	var w0: float = float(widths[0])
	var w1: float = float(widths[1])
	var w2: float = float(widths[2])
	var rings: Array[Dictionary] = [
		_r(p0, w0, w0 * 0.56, bones, HeroMeshAtelier.MAT_HAIR, {"n": 2.0, "ao": 0.54, "g": 0.0}),
		_r(p1, w1, w1 * 0.54, bones, HeroMeshAtelier.MAT_HAIR, {"n": 2.0, "ao": 0.84, "g": 0.10}),
		_r(p2, w2, w2 * 0.52, bones, HeroMeshAtelier.MAT_HAIR, {"n": 2.0, "ao": 0.98, "g": 0.18}),
	]
	_loft(s, rings, {"n": 2.0, "sides": 12, "subdiv": 3, "cap_end": true, "side": across, "proxy": 0.16})


## The girl's hair (docs/26 §7): a side-swept fringe to her left (+X), two fuller
## locks framing her face over the ears, and hair gathered back to the braid.
static func _hair_braided(s: HeroMeshAtelier.Sculpt) -> void:
	var head: Dictionary = _w([B.HEAD, 1.0])
	_hair_cap(s, 1.655, 1.515)
	var locks: Array[Array] = [
		[Vector3(-0.08, 1.71, -0.105), Vector3(0.28, -0.8, -0.53), 0.088, 0.056, 0.015],
		[Vector3(-0.035, 1.718, -0.118), Vector3(0.36, -0.76, -0.54), 0.096, 0.06, 0.016],
		[Vector3(0.01, 1.716, -0.12), Vector3(0.42, -0.74, -0.52), 0.092, 0.058, 0.015],
		[Vector3(0.055, 1.708, -0.114), Vector3(0.48, -0.74, -0.47), 0.084, 0.052, 0.014],
		# Framing the face, down past the ears.
		[Vector3(0.13, 1.67, -0.05), Vector3(0.22, -0.94, -0.18), 0.105, 0.054, 0.012],
		[Vector3(-0.13, 1.67, -0.05), Vector3(-0.22, -0.94, -0.18), 0.105, 0.054, 0.012],
		[Vector3(0.142, 1.64, 0.04), Vector3(0.2, -0.95, 0.15), 0.09, 0.052, 0.01],
		[Vector3(-0.142, 1.64, 0.04), Vector3(-0.2, -0.95, 0.15), 0.09, 0.052, 0.01],
		# Swept back toward the left nape, where the braid begins.
		[Vector3(0.06, 1.74, 0.05), Vector3(-0.35, -0.5, 0.79), 0.11, 0.06, 0.015],
		[Vector3(-0.06, 1.74, 0.06), Vector3(-0.1, -0.55, 0.83), 0.105, 0.06, 0.015],
	]
	for entry: Array in locks:
		_lock(s, entry[0], entry[1], entry[2], entry[3], entry[4], head)


## One lock of hair: a chunky, flat-planed clay shingle clump (n=2.25, d = w * 0.40, proxy = 0.68)
## that hugs the head's curvature with soft root AO so locks blend into a sculpted maquette hair mass.
static func _lock(s: HeroMeshAtelier.Sculpt, root: Vector3, dir: Vector3, length: float, width: float, droop: float, bones: Dictionary) -> void:
	var d: Vector3 = dir.normalized()
	var outward: Vector3 = (root - Vector3(0.0, 1.63, 0.0)).normalized()
	var across: Vector3 = outward.cross(d)
	if across.length() < 0.2:
		across = Vector3.RIGHT
	across = across.normalized()
	var rings: Array[Dictionary] = []
	for index: int in 4:
		var u: float = float(index) / 3.0
		var center: Vector3 = root + d * length * u + Vector3(0.0, -droop * u * u, 0.0)
		var w: float = width * (1.0 - 0.84 * pow(u, 1.35))
		var ao_val: float = lerpf(0.72, 0.98, u)
		rings.append(_r(center, w, w * 0.44, bones, HeroMeshAtelier.MAT_HAIR, {"n": 2.1, "ao": ao_val, "g": 0.22 * u}))
	_loft(s, rings, {"n": 2.1, "sides": 10, "subdiv": 3, "cap_end": true, "side": across, "proxy": 0.25})


# --- The shirt and the breeches' seat -------------------------------------------------

## The shirt's shoulders follow the arm (docs/26 §3: one continuous figure): above
## the chest and out toward each shoulder, a vertex leans from the torso's bones
## onto that side's clavicle and upper arm, so a raised arm stretches the shoulder
## seam instead of opening a gap.
static func shoulder_weights(point: Vector3, bones: Dictionary) -> Dictionary:
	var share: float = smoothstep(0.11, 0.2, absf(point.x)) * smoothstep(1.2, 1.33, point.y)
	if share <= 0.0:
		return bones
	var clavicle: int = B.CLAVICLE_L if point.x < 0.0 else B.CLAVICLE_R
	var upper: int = B.UPPER_ARM_L if point.x < 0.0 else B.UPPER_ARM_R
	var blended: Dictionary = {}
	for bone: Variant in bones:
		blended[bone] = float(bones[bone]) * (1.0 - share)
	blended[clavicle] = float(blended.get(clavicle, 0.0)) + share * 0.55
	blended[upper] = float(blended.get(upper, 0.0)) + share * 0.45
	return blended


static func _torso() -> ArrayMesh:
	var s: HeroMeshAtelier.Sculpt = HeroMeshAtelier.Sculpt.new(true)
	# Coarse cream-oat homespun linen undertunic (ground-truth turnaround sheet):
	# worn under the dark moss-peat waistcoat, with a chunky frayed lower skirt hem hanging to upper-thigh level.
	var fold_fn: Callable = func(theta: float, t: float, p: Vector3) -> Vector3:
		var fold: float = sin(theta * 9.0 + 0.4) * (1.0 - smoothstep(0.75, 1.0, t))
		var center_z: float = shirt_at(p.y).z
		var radial: Vector3 = Vector3(p.x, 0.0, p.z - center_z)
		return p + radial.normalized() * 0.0035 * fold if radial.length() > 0.001 else p
	var shade_fn: Callable = func(theta: float, t: float, c: Color) -> Color:
		if absf(c.b - HeroMeshAtelier.MAT_LINEN) > 0.01:
			return c
		return Color(c.r * (0.86 + 0.14 * (0.5 + 0.5 * sin(theta * 9.0 + 0.4))) * (1.0 - 0.14 * (1.0 - smoothstep(0.0, 0.18, t))), c.g, c.b, c.a)
	var shirt: Array[Dictionary] = []
	for ring: Vector4 in SHIRT_RINGS:
		shirt.append(_r(Vector3(0.0, ring.x, ring.w), ring.y, ring.z, HeroMeshAtelier._torso_bones(ring.x), HeroMeshAtelier.MAT_LINEN))
	shirt.append(_r(Vector3(0.0, 1.422, 0.006), 0.049, 0.051, _w([B.CHEST, 0.2, B.NECK, 0.8]), HeroMeshAtelier.MAT_SKIN))
	shirt.append(_r(Vector3(0.0, 1.504, 0.006), 0.045, 0.047, _w([B.NECK, 0.5, B.HEAD, 0.5]), HeroMeshAtelier.MAT_SKIN))
	_loft(s, shirt, {"n": 2.3, "cap_start": true, "sides": 20, "offset_fn": fold_fn, "color_fn": shade_fn,
		"weight_at": func(point: Vector3, _t: float, bones: Dictionary) -> Dictionary: return shoulder_weights(point, bones)})
	# The chunky, frayed cream-oat linen undertunic skirt hanging below the waistcoat to upper-thigh level (y=0.835..0.985).
	var skirt_stride_fn: Callable = func(p: Vector3, t: float, _base: Dictionary) -> Dictionary:
		var lean: float = clampf(p.x / 0.18, -1.0, 1.0)
		var left: float = t * (0.2 + 0.55 * maxf(0.0, -lean))
		var right: float = t * (0.2 + 0.55 * maxf(0.0, lean))
		return {B.HIPS: maxf(0.0, 1.0 - left - right), B.THIGH_L: left, B.THIGH_R: right}
	var skirt_pleat_fn: Callable = func(theta: float, t: float, p: Vector3) -> Vector3:
		var pleat: float = sin(theta * 11.0 + 0.3) * 0.003 * smoothstep(0.1, 1.0, t)
		var fray: float = 0.006 * sin(theta * 23.0) * smoothstep(0.82, 1.0, t)
		var outward: Vector3 = Vector3(p.x, 0.0, p.z).normalized()
		return p + outward * pleat + Vector3(0.0, fray, 0.0)
	_loft(s, [
		_r(Vector3(0.0, 0.985, 0.0), 0.163, 0.123, HeroMeshAtelier._torso_bones(0.985), HeroMeshAtelier.MAT_LINEN, {"ao": HeroMeshAtelier.UNDER_LIP_AO}),
		_r(Vector3(0.0, 0.935, 0.002), 0.172, 0.13, _w([B.HIPS, 1.0]), HeroMeshAtelier.MAT_LINEN),
		_r(Vector3(0.0, 0.88, 0.004), 0.178, 0.135, _w([B.HIPS, 1.0]), HeroMeshAtelier.MAT_LINEN, {"g": 0.35}),
		_r(Vector3(0.0, 0.835, 0.005), 0.182, 0.138, _w([B.HIPS, 1.0]), HeroMeshAtelier.MAT_LINEN, {"g": 0.75, "ao": 0.82}),
	], {"n": 2.35, "sides": 26, "subdiv": 2, "offset_fn": skirt_pleat_fn, "color_fn": shade_fn, "weight_at": skirt_stride_fn})
	# The open collar's two soft points, lying on the collarbones under the neckerchief.
	for side: float in [-1.0, 1.0]:
		_loft(s, [
			_r(shirt_point(1.405, side * 0.55, 0.004), 0.022, 0.003, _w([B.CHEST, 1.0]), HeroMeshAtelier.MAT_LINEN, {"g": 0.6}),
			_r(shirt_point(1.37, side * 0.42, 0.006), 0.016, 0.003, _w([B.CHEST, 1.0]), HeroMeshAtelier.MAT_LINEN, {"g": 0.8}),
			_r(shirt_point(1.345, side * 0.28, 0.006), 0.004, 0.002, _w([B.CHEST, 1.0]), HeroMeshAtelier.MAT_LINEN),
		], {"sides": 6, "subdiv": 2, "cap_start": true, "cap_end": true, "side": Vector3(side, 0.0, 0.0)})
	# The breeches' seat underneath the undertunic skirt.
	var seat: Array[Dictionary] = [
		_r(Vector3(0.0, 0.8, 0.012), 0.166, 0.12, _w([B.HIPS, 1.0]), HeroMeshAtelier.MAT_BREECHES, {"ao": 0.6}),
		_r(Vector3(0.0, 0.86, 0.008), 0.17, 0.126, _w([B.HIPS, 1.0]), HeroMeshAtelier.MAT_BREECHES),
		_r(Vector3(0.0, 0.92, 0.004), 0.164, 0.122, _w([B.HIPS, 1.0]), HeroMeshAtelier.MAT_BREECHES),
		_r(Vector3(0.0, 0.968, 0.0), 0.158, 0.118, HeroMeshAtelier._torso_bones(0.968), HeroMeshAtelier.MAT_BREECHES),
		_r(Vector3(0.0, 0.998, 0.0), 0.159, 0.12, HeroMeshAtelier._torso_bones(0.998), HeroMeshAtelier.MAT_BREECHES, {"g": 0.6}),
		_r(Vector3(0.0, 1.006, 0.0), 0.152, 0.114, HeroMeshAtelier._torso_bones(1.006), HeroMeshAtelier.MAT_BREECHES, {"ao": HeroMeshAtelier.UNDER_LIP_AO}),
	]
	_loft(s, seat, {"n": 2.4, "cap_start": true, "sides": 20, "subdiv": 2})
	return s.commit(&"mesh_torso_coat")


# --- Patchwork waistcoat, cross-body strap, wooden sword and neckerchief -------------------

static func _braces_scarf(look: HeroAppearanceResource) -> ArrayMesh:
	var s: HeroMeshAtelier.Sculpt = HeroMeshAtelier.Sculpt.new(true)
	var girl: bool = is_girl(look)
	# Both youths wear the chunky, double-sided dark moss-peat patchwork waistcoat over the oat-linen undertunic.
	_waistcoat(s, girl)
	if girl:
		_braid(s)
	# Cross-body embossed leather satchel strap running diagonally from the right shoulder across the chest and back to the left hip satchel.
	var strap_front: Array[Dictionary] = []
	for station: Vector3 in [
		Vector3(0.975, -1.28, 0.02),
		Vector3(1.06, -0.78, 0.022),
		Vector3(1.16, -0.26, 0.022),
		Vector3(1.26, 0.18, 0.022),
		Vector3(1.35, 0.52, 0.02),
		Vector3(1.405, 0.78, 0.016),
	]:
		strap_front.append(_r(shirt_point(station.x, station.y, station.z), 0.019, 0.0045, HeroMeshAtelier._torso_bones(station.x), HeroMeshAtelier.MAT_LEATHER, {"g": 0.6}))
	strap_front.append(_r(Vector3(0.11, 1.422, 0.002), 0.019, 0.0045, _w([B.CHEST, 1.0]), HeroMeshAtelier.MAT_LEATHER, {"g": 0.7}))
	for station: Vector3 in [
		Vector3(1.38, PI - 0.72, 0.018),
		Vector3(1.26, PI - 0.35, 0.02),
		Vector3(1.12, PI + 0.18, 0.02),
		Vector3(0.985, -1.45, 0.02),
	]:
		strap_front.append(_r(shirt_point(station.x, station.y, station.z), 0.019, 0.0045, HeroMeshAtelier._torso_bones(station.x), HeroMeshAtelier.MAT_LEATHER, {"g": 0.55}))
	_loft(s, strap_front, {"n": 4.2, "sides": 8, "subdiv": 2, "cap_start": true, "cap_end": true, "side": Vector3.RIGHT, "proxy": 0.0,
		"weight_at": func(point: Vector3, _t: float, bones: Dictionary) -> Dictionary: return shoulder_weights(point, bones)})
	# Carved wooden practice sword hanging at the right hip (+X), matching the 4-view turnaround sheet.
	_wooden_hip_sword(s)
	# Tucked throat neckerchief/collar fold under the woad-blue cloak, keeping scarf_front < shirt_front - 0.01.
	var neck: Dictionary = _w([B.CHEST, 0.5, B.NECK, 0.5])
	var scarf: float = HeroMeshAtelier.MAT_TUNIC
	_loft(s, [
		_r(Vector3(0.0, 1.388, 0.002), 0.092, 0.092, _w([B.CHEST, 0.8, B.NECK, 0.2]), scarf, {"ao": HeroMeshAtelier.UNDER_LIP_AO}),
		_r(Vector3(0.0, 1.408, 0.002), 0.094, 0.092, neck, scarf, {"g": 0.35}),
		_r(Vector3(0.0, 1.426, 0.004), 0.080, 0.080, neck, scarf, {"g": 0.4}),
		_r(Vector3(0.0, 1.440, 0.006), 0.056, 0.058, _w([B.NECK, 1.0]), scarf, {"ao": HeroMeshAtelier.UNDER_LIP_AO}),
	], {"subdiv": 2, "sides": 18, "proxy": 0.6})
	var chest_only: Dictionary = _w([B.CHEST, 1.0])
	var knot: Vector3 = shirt_point(1.39, 0.0, 0.026)
	HeroMeshAtelier._ellipsoid(s, knot, Vector3(0.028, 0.022, 0.018), chest_only, scarf, Vector3.FORWARD, {"g": 0.4})
	_loft(s, [_r(shirt_point(1.41, -0.48, 0.012), 0.014, 0.007, chest_only, scarf), _r(knot + Vector3(0.0, 0.004, 0.005), 0.015, 0.008, chest_only, scarf),
		_r(shirt_point(1.41, 0.48, 0.012), 0.014, 0.007, chest_only, scarf)], {"sides": 6, "subdiv": 2, "side": Vector3.UP})
	_talisman(s, girl)
	return s.commit(&"mesh_pauldrons_tabard")


## Chunky, double-sided dark moss-peat patchwork waistcoat / vest (ground-truth turnaround sheet):
## worn over the cream-oat linen undertunic, split down the center chest, with hand-darned patches and cross-stitching.
static func _waistcoat(s: HeroMeshAtelier.Sculpt, girl: bool = false) -> void:
	var gap: float = 0.22 if girl else 0.16
	var span: float = PI - gap
	var thick: float = 0.010
	var arc_fn: Callable = func(theta: float, _t: float, w: float, d: float) -> Vector2:
		var outer: bool = theta < PI
		var phi: float = lerpf(-span, span, theta / PI) if outer else lerpf(span, -span, (theta - PI) / PI)
		var rw: float = w + (thick if outer else -thick)
		var rd: float = d + (thick if outer else -thick)
		return Vector2(rw * sin(phi), rd * cos(phi))
	var rings: Array[Dictionary] = []
	for y: float in [0.975, 1.05, 1.13, 1.21, 1.285, 1.35]:
		var at: Vector3 = shirt_at(y)
		rings.append(_r(Vector3(0.0, y, at.z), at.x + 0.014, at.y + 0.014, HeroMeshAtelier._torso_bones(y), HeroMeshAtelier.MAT_TABARD,
			{"g": 0.65 if y > 1.3 or y < 1.0 else 0.25, "ao": HeroMeshAtelier.UNDER_LIP_AO if y < 1.0 else 1.0}))
	_loft(s, rings, {"sides": 28, "subdiv": 2, "section": arc_fn, "proxy": 0.0,
		"weight_at": func(point: Vector3, _t: float, bones: Dictionary) -> Dictionary: return shoulder_weights(point, bones)})
	# Hand-darned rectangular patchwork panels stitched onto the waistcoat front (seen in front & 3/4 turnaround views).
	for patch_spec: Array in [[-0.42, 1.19, 0.026, 0.032], [0.46, 1.08, 0.028, 0.026]]:
		var angle: float = float(patch_spec[0])
		var py: float = float(patch_spec[1])
		var pw: float = float(patch_spec[2])
		var ph: float = float(patch_spec[3])
		var p_at: Vector3 = shirt_point(py, angle, 0.023)
		var p_bones: Dictionary = HeroMeshAtelier._torso_bones(py)
		_loft(s, [
			_r(p_at + Vector3(0.0, 0.0, 0.004), pw, ph, p_bones, HeroMeshAtelier.MAT_BREECHES, {"n": 4.2, "ao": HeroMeshAtelier.UNDER_LIP_AO}),
			_r(p_at - Vector3(0.0, 0.0, 0.003), pw * 0.96, ph * 0.96, p_bones, HeroMeshAtelier.MAT_BREECHES, {"n": 4.2, "g": 0.6}),
		], {"subdiv": 1, "sides": 10, "cap_end": true, "side": Vector3.RIGHT})
		for stitch_i: int in 4:
			var sy: float = py + lerpf(-ph * 0.7, ph * 0.7, float(stitch_i) / 3.0)
			HeroMeshAtelier._ellipsoid(s, shirt_point(sy, angle + (0.12 if angle < 0.0 else -0.12), 0.026), Vector3(0.005, 0.0025, 0.003),
				p_bones, HeroMeshAtelier.MAT_ROPE, Vector3.RIGHT, {"g": 0.75})
	if girl:
		# The girl's hemp cord lacing criss-crossing the waistcoat opening.
		var lace: Array[Dictionary] = []
		for step: int in 9:
			var y: float = lerpf(1.0, 1.31, float(step) / 8.0)
			var swing: float = -1.0 if step % 2 == 0 else 1.0
			lace.append(_r(shirt_point(y, swing * gap * 0.62, 0.016), 0.003, 0.003, HeroMeshAtelier._torso_bones(y), HeroMeshAtelier.MAT_ROPE))
		_loft(s, lace, {"sides": 5, "subdiv": 2, "cap_start": true, "cap_end": true})


## The chunky carved wooden practice sword hanging at the youth's right hip (+X = 0.195),
## with a rounded carved pommel, cord-wrapped grip, engraved crossguard, and faceted oak blade.
static func _wooden_hip_sword(s: HeroMeshAtelier.Sculpt) -> void:
	var hip_bones: Dictionary = _w([B.HIPS, 0.85, B.THIGH_R, 0.15])
	var blade_low_bones: Dictionary = _w([B.HIPS, 0.45, B.THIGH_R, 0.55])
	var hilt_top: Vector3 = Vector3(0.196, 1.15, -0.055)
	var guard_at: Vector3 = Vector3(0.196, 0.99, -0.02)
	var blade_tip: Vector3 = Vector3(0.192, 0.54, 0.085)
	var axis: Vector3 = (blade_tip - hilt_top).normalized()
	# Round carved wooden pommel with a central groove.
	HeroMeshAtelier._ellipsoid(s, hilt_top, Vector3(0.024, 0.022, 0.026), hip_bones, HeroMeshAtelier.MAT_TIMBER, axis, {"g": 0.75})
	HeroMeshAtelier._band(s, hilt_top + axis * 0.008, axis, 0.025, 0.027, 0.008, hip_bones, HeroMeshAtelier.MAT_BARK)
	# Cord-wrapped wooden grip.
	_loft(s, [
		_r(hilt_top + axis * 0.02, 0.015, 0.018, hip_bones, HeroMeshAtelier.MAT_ROPE, {"g": 0.5}),
		_r(guard_at - axis * 0.015, 0.016, 0.019, hip_bones, HeroMeshAtelier.MAT_ROPE, {"g": 0.5}),
	], {"sides": 8, "subdiv": 2, "side": Vector3.RIGHT})
	# Chunky curved wooden crossguard with carved knotwork chamfers.
	_loft(s, [
		_r(guard_at + Vector3(0.0, 0.012, -0.078), 0.015, 0.018, hip_bones, HeroMeshAtelier.MAT_TIMBER, {"n": 3.5, "g": 0.8}),
		_r(guard_at, 0.022, 0.026, hip_bones, HeroMeshAtelier.MAT_TIMBER, {"n": 3.5, "g": 0.9}),
		_r(guard_at + Vector3(0.0, -0.012, 0.078), 0.015, 0.018, hip_bones, HeroMeshAtelier.MAT_TIMBER, {"n": 3.5, "g": 0.8}),
	], {"sides": 8, "subdiv": 2, "cap_start": true, "cap_end": true, "side": Vector3.RIGHT})
	# Broad, chunky faceted wooden blade tapering to a rounded practice tip.
	_loft(s, [
		_r(guard_at + axis * 0.018, 0.011, 0.032, hip_bones, HeroMeshAtelier.MAT_TIMBER, {"n": 1.5, "g": 0.65}),
		_r(guard_at.lerp(blade_tip, 0.45), 0.01, 0.03, hip_bones, HeroMeshAtelier.MAT_TIMBER, {"n": 1.5, "g": 0.7}),
		_r(guard_at.lerp(blade_tip, 0.85), 0.008, 0.022, blade_low_bones, HeroMeshAtelier.MAT_TIMBER, {"n": 1.5, "g": 0.75}),
		_r(blade_tip, 0.004, 0.008, blade_low_bones, HeroMeshAtelier.MAT_TIMBER, {"n": 1.8, "g": 0.85}),
	], {"sides": 8, "subdiv": 2, "cap_start": true, "cap_end": true, "side": Vector3.RIGHT})


## The girl's braid (docs/26 §7): from the back of her head over her left shoulder
## and down onto her chest, plaited in alternating lobes, tied off with a ribbon in
## the Fellowship's colour. Drawn unscaled: its root meets the head's 1.18x hair.
static func _braid(s: HeroMeshAtelier.Sculpt) -> void:
	var warp: Callable = head_warp()
	# Over the capelet, never under it: out round the neck, across the left shoulder's top, down the front.
	var path: Array[Vector3] = [warp.call(Vector3(-0.07, 1.55, 0.11)), Vector3(-0.13, 1.475, 0.1), Vector3(-0.2, 1.445, 0.0),
		Vector3(-0.235, 1.4, -0.1), Vector3(-0.21, 1.31, -0.18), Vector3(-0.17, 1.21, -0.17)]
	var weights: Array[Dictionary] = [_w([B.HEAD, 0.8, B.NECK, 0.2]), _w([B.NECK, 0.6, B.CHEST, 0.4]), _w([B.CHEST, 0.6, B.CLAVICLE_L, 0.4]),
		_w([B.CHEST, 1.0]), _w([B.CHEST, 1.0]), _w([B.CHEST, 1.0])]
	var hair: float = HeroMeshAtelier.MAT_HAIR
	var lobes: int = 15
	for lobe: int in lobes:
		var u: float = float(lobe) / float(lobes - 1)
		var along: float = u * float(path.size() - 1)
		var index: int = mini(int(along), path.size() - 2)
		var f: float = along - float(index)
		var at: Vector3 = path[index].lerp(path[index + 1], f)
		var dir: Vector3 = (path[index + 1] - path[index]).normalized()
		var across: Vector3 = dir.cross(Vector3.FORWARD).normalized() * (0.007 if lobe % 2 == 0 else -0.007)
		var bones: Dictionary = HeroMeshAtelier._blend_bones(weights[index], weights[index + 1], f)
		var r: float = lerpf(0.026, 0.017, u)
		_loft(s, [_r(at + across - dir * r * 0.9, r * 0.45, r * 0.4, bones, hair), _r(at + across, r, r * 0.82, bones, hair),
			_r(at + across + dir * r * 0.9, r * 0.45, r * 0.4, bones, hair)], {"sides": 8, "subdiv": 2, "cap_start": true, "cap_end": true})
	var end: Vector3 = path[path.size() - 1]
	var chest: Dictionary = _w([B.CHEST, 1.0])
	HeroMeshAtelier._band(s, end + Vector3(0.0, 0.006, 0.0), Vector3.DOWN, 0.017, 0.016, 0.014, chest, HeroMeshAtelier.MAT_TUNIC)
	for tail: float in [-1.0, 1.0]:
		_loft(s, [_r(end + Vector3(0.006 * tail, 0.004, -0.004), 0.008, 0.002, chest, HeroMeshAtelier.MAT_TUNIC),
			_r(end + Vector3(0.022 * tail, -0.03, -0.01), 0.006, 0.002, chest, HeroMeshAtelier.MAT_TUNIC)], {"sides": 5, "cap_start": true, "cap_end": true})
	_loft(s, [_r(end - Vector3(0.0, 0.01, 0.0), 0.016, 0.014, chest, hair), _r(end - Vector3(0.0, 0.05, -0.004), 0.004, 0.004, chest, hair)],
		{"sides": 7, "subdiv": 2, "cap_end": true})


## A talisman on a cord under the neckerchief (docs/26 §2, Susan Cooper): the boy's carved acorn, the girl's brass button.
static func _talisman(s: HeroMeshAtelier.Sculpt, girl: bool) -> void:
	var chest: Dictionary = _w([B.CHEST, 1.0])
	var at: Vector3 = shirt_point(1.285, 0.04, 0.02)
	for side: float in [-1.0, 1.0]:
		_loft(s, [_r(shirt_point(1.4, side * 0.5, 0.006), 0.0018, 0.0018, chest, HeroMeshAtelier.MAT_ROPE),
			_r(shirt_point(1.34, side * 0.25, 0.012), 0.0018, 0.0018, chest, HeroMeshAtelier.MAT_ROPE),
			_r(at + Vector3(0.0, 0.016, 0.0), 0.0018, 0.0018, chest, HeroMeshAtelier.MAT_ROPE)], {"sides": 4, "subdiv": 2})
	if girl:
		_loft(s, [_r(at + Vector3(0.0, 0.0, 0.003), 0.013, 0.013, chest, HeroMeshAtelier.MAT_BRASS, {"ao": 0.6}),
			_r(at - Vector3(0.0, 0.0, 0.002), 0.012, 0.012, chest, HeroMeshAtelier.MAT_BRASS, {"g": 1.0})],
			{"sides": 12, "subdiv": 1, "cap_end": true, "side": Vector3.RIGHT})
	else:
		HeroMeshAtelier._ellipsoid(s, at, Vector3(0.011, 0.014, 0.011), chest, HeroMeshAtelier.MAT_TIMBER, Vector3.DOWN, {"g": 0.4})
		HeroMeshAtelier._ellipsoid(s, at + Vector3(0.0, 0.011, 0.0), Vector3(0.012, 0.006, 0.012), chest, HeroMeshAtelier.MAT_BARK, Vector3.UP)


# --- Arms, hands, legs and boots ------------------------------------------------------------

static func _limbs(look: HeroAppearanceResource) -> ArrayMesh:
	var s: HeroMeshAtelier.Sculpt = HeroMeshAtelier.Sculpt.new(true)
	var girl: bool = is_girl(look)
	for side: float in [-1.0, 1.0]:
		_arm(s, side)
		_hand(s, side)
		if girl:
			_split_skirt(s, side)
		else:
			_leg(s, side)
		_boot(s, side)
	return s.commit(&"mesh_limbs_boots")


## Full-length coarse cream-oat linen sleeves (ground-truth turnaround sheet):
## running from the shoulder past the elbow all the way to a thick stitched wrist cuff.
static func _arm(s: HeroMeshAtelier.Sculpt, side: float) -> void:
	var clavicle: int = B.CLAVICLE_L if side < 0.0 else B.CLAVICLE_R
	var upper: int = B.UPPER_ARM_L if side < 0.0 else B.UPPER_ARM_R
	var fore: int = B.FOREARM_L if side < 0.0 else B.FOREARM_R
	var hand: int = B.HAND_L if side < 0.0 else B.HAND_R
	var shoulder: Vector3 = HeroRigBuilder.BONE_HEADS[upper]
	var elbow: Vector3 = HeroRigBuilder.BONE_HEADS[fore]
	var wrist: Vector3 = HeroRigBuilder.BONE_HEADS[hand]
	var linen: float = HeroMeshAtelier.MAT_LINEN
	var crease_fn: Callable = func(theta: float, t: float, c: Color) -> Color:
		return Color(c.r * (0.84 + 0.16 * cos(theta * 3.0 + t * 14.0)), c.g, c.b, c.a) if absf(c.b - linen) < 0.01 else c
	_loft(s, [
		_r(shoulder + Vector3(-0.05 * side, -0.034, 0.0), 0.046, 0.054, _w([clavicle, 0.5, upper, 0.5]), linen, {"ao": 0.78}),
		_r(shoulder + Vector3(-0.012 * side, -0.026, 0.0), 0.054, 0.058, _w([clavicle, 0.3, upper, 0.7]), linen),
		_r(shoulder.lerp(elbow, 0.25), 0.062, 0.064, _w([clavicle, 0.1, upper, 0.9]), linen),
		_r(shoulder.lerp(elbow, 0.65), 0.06, 0.062, _w([upper, 1.0]), linen),
		_r(elbow, 0.058, 0.06, _w([upper, 0.5, fore, 0.5]), linen, {"ao": 0.82}),
		_r(elbow.lerp(wrist, 0.35), 0.055, 0.056, _w([upper, 0.08, fore, 0.92]), linen),
		_r(elbow.lerp(wrist, 0.72), 0.049, 0.05, _w([fore, 1.0]), linen),
		_r(elbow.lerp(wrist, 0.92), 0.043, 0.044, _w([fore, 0.8, hand, 0.2]), linen, {"ao": HeroMeshAtelier.UNDER_LIP_AO}),
	], {"cap_start": true, "color_fn": crease_fn, "side": Vector3.FORWARD})
	# Thick stitched oat-linen wrist cuff just above the bare clay hand.
	_loft(s, [
		_r(elbow.lerp(wrist, 0.84), 0.046, 0.047, _w([fore, 0.9, hand, 0.1]), linen, {"ao": HeroMeshAtelier.UNDER_LIP_AO}),
		_r(elbow.lerp(wrist, 0.89), 0.053, 0.054, _w([fore, 0.85, hand, 0.15]), linen, {"g": 0.75}),
		_r(elbow.lerp(wrist, 0.95), 0.051, 0.052, _w([fore, 0.7, hand, 0.3]), linen, {"g": 0.65}),
		_r(elbow.lerp(wrist, 0.98), 0.036, 0.035, _w([fore, 0.55, hand, 0.45]), linen, {"ao": HeroMeshAtelier.UNDER_LIP_AO}),
	], {"subdiv": 2, "sides": 14, "side": Vector3.FORWARD})


## A bare, sculpted clay maquette hand (1.22x, ground-truth turnaround sheet):
## emerging from the long linen sleeve cuff with a palm, four two-jointed fingers, and a thumb.
static func _hand(s: HeroMeshAtelier.Sculpt, side: float) -> void:
	var fore: int = B.FOREARM_L if side < 0.0 else B.FOREARM_R
	var hand: int = B.HAND_L if side < 0.0 else B.HAND_R
	var wrist: Vector3 = HeroRigBuilder.BONE_HEADS[hand]
	var down: Vector3 = HeroRigBuilder.rest_direction(hand)
	var on_hand: Dictionary = _w([hand, 1.0])
	var skin: float = HeroMeshAtelier.MAT_SKIN
	var before: Callable = s.warp
	var k: float = HeroAppearanceResource.YOUTH_EXTREMITY_SCALE
	s.warp = scale_about(wrist, Vector3(k, k, k))
	# The palm: the heel of the hand to the knuckles, broad front to back.
	_loft(s, [
		_r(wrist + down * 0.004, 0.03, 0.025, _w([fore, 0.3, hand, 0.7]), skin),
		_r(wrist + down * 0.028, 0.038, 0.022, on_hand, skin),
		_r(wrist + down * 0.052, 0.041, 0.02, on_hand, skin),
		_r(wrist + down * 0.07, 0.038, 0.017, on_hand, skin, {"g": 0.35}),
		_r(wrist + down * 0.078, 0.03, 0.013, on_hand, skin),
	], {"cap_end": true, "side": Vector3.FORWARD, "n": 2.4})
	# Four fingers, index (front) to little, curling a little toward the palm (-side in x).
	var spreads: Array[float] = [-0.026, -0.009, 0.008, 0.024]
	var lengths: Array[float] = [0.05, 0.055, 0.052, 0.042]
	for finger: int in 4:
		var base: Vector3 = wrist + down * 0.07 + Vector3(0.0, 0.0, spreads[finger])
		var length: float = lengths[finger]
		var curl: Vector3 = Vector3(-side, 0.0, 0.0)
		var knuckle: Vector3 = base + down * length * 0.45 + curl * length * 0.08
		var tip: Vector3 = base + down * length * 0.85 + curl * length * 0.38
		var r: float = 0.0085 if finger < 3 else 0.0075
		_loft(s, [
			_r(base, r * 1.05, r, on_hand, skin),
			_r(knuckle, r, r * 0.95, on_hand, skin, {"g": 0.35}),
			_r(tip, r * 0.8, r * 0.78, on_hand, skin),
		], {"sides": 7, "subdiv": 2, "cap_end": true, "side": Vector3.FORWARD})
	# The thumb, out from the heel of the hand toward the front, bending in at its tip.
	_loft(s, [
		_r(wrist + down * 0.022 + Vector3(-side * 0.008, 0.0, -0.024), 0.014, 0.013, on_hand, skin),
		_r(wrist + down * 0.046 + Vector3(-side * 0.014, 0.0, -0.042), 0.012, 0.011, on_hand, skin),
		_r(wrist + down * 0.068 + Vector3(-side * 0.02, 0.0, -0.05), 0.0095, 0.009, on_hand, skin, {"g": 0.3}),
		_r(wrist + down * 0.082 + Vector3(-side * 0.024, 0.0, -0.048), 0.007, 0.007, on_hand, skin),
	], {"sides": 7, "subdiv": 2, "cap_end": true})
	s.warp = before


## Earth-brown homespun trousers (ground-truth turnaround sheet), running down past the knee
## to a thick stitched cuff above the ankle (y=0.28), with vertical darning stitches on the outer calf.
static func _leg(s: HeroMeshAtelier.Sculpt, side: float) -> void:
	var thigh: int = B.THIGH_L if side < 0.0 else B.THIGH_R
	var shin: int = B.SHIN_L if side < 0.0 else B.SHIN_R
	var x: float = 0.104 * side
	var cloth: float = HeroMeshAtelier.MAT_BREECHES
	var drape_fn: Callable = func(theta: float, t: float, c: Color) -> Color:
		return Color(c.r * (0.86 + 0.14 * sin(theta * 4.0 + t * 8.0) * smoothstep(0.2, 1.0, t)), c.g, c.b, c.a)
	_loft(s, [
		_r(Vector3(x * 0.95, 0.93, 0.004), 0.1, 0.101, _w([B.HIPS, 0.7, thigh, 0.3]), cloth, {"ao": 0.7}),
		_r(Vector3(x, 0.84, 0.0), 0.097, 0.097, _w([B.HIPS, 0.25, thigh, 0.75]), cloth),
		_r(Vector3(x, 0.72, -0.004), 0.088, 0.088, _w([thigh, 1.0]), cloth),
		_r(Vector3(x * 1.02, 0.61, -0.008), 0.079, 0.08, _w([thigh, 0.9, shin, 0.1]), cloth),
		_r(Vector3(x * 1.03, 0.52, -0.01), 0.075, 0.077, _w([thigh, 0.5, shin, 0.5]), cloth),
		_r(Vector3(x * 1.04, 0.43, -0.006), 0.072, 0.073, _w([shin, 1.0]), cloth),
		_r(Vector3(x * 1.05, 0.34, -0.001), 0.068, 0.069, _w([shin, 1.0]), cloth, {"g": 0.35}),
		_r(Vector3(x * 1.06, 0.282, 0.004), 0.061, 0.062, _w([shin, 1.0]), cloth, {"ao": 0.72}),
	], {"color_fn": drape_fn})
	# Thick stitched trouser cuff above the ankle (y=0.282).
	HeroMeshAtelier._band(s, Vector3(x * 1.06, 0.285, 0.004), Vector3.DOWN, 0.066, 0.067, 0.024, _w([shin, 1.0]), cloth)
	# Vertical row of hand-darned seam stitches on the outer lower trouser leg (seen in profile turnaround view).
	for stitch_y: float in [0.32, 0.345, 0.37, 0.395]:
		HeroMeshAtelier._ellipsoid(s, Vector3(x * 1.05 + side * 0.068, stitch_y, -0.002), Vector3(0.003, 0.003, 0.006),
			_w([shin, 1.0]), HeroMeshAtelier.MAT_ROPE, Vector3.FORWARD, {"g": 0.7})
	# Coarse oat-wool sock between the trouser cuff and the ankle boot top.
	var stocking: float = HeroMeshAtelier.MAT_LINEN
	_loft(s, [
		_r(Vector3(x * 1.06, 0.288, 0.004), 0.049, 0.05, _w([shin, 1.0]), stocking, {"ao": 0.7}),
		_r(Vector3(x * 1.065, 0.255, 0.007), 0.046, 0.048, _w([shin, 1.0]), stocking),
		_r(Vector3(x * 1.07, 0.22, 0.01), 0.042, 0.044, _w([shin, 1.0]), stocking),
	], {"subdiv": 2})


## The girl's split riding skirt (docs/26 §7): each leg a full, flared panel of
## russet wool from the hip to just below the knee, its hem rolled, so she runs
## and climbs freely; then the same striped stocking.
static func _split_skirt(s: HeroMeshAtelier.Sculpt, side: float) -> void:
	var thigh: int = B.THIGH_L if side < 0.0 else B.THIGH_R
	var shin: int = B.SHIN_L if side < 0.0 else B.SHIN_R
	var x: float = 0.104 * side
	var cloth: float = HeroMeshAtelier.MAT_BREECHES
	var drape_fn: Callable = func(theta: float, t: float, c: Color) -> Color:
		return Color(c.r * (0.86 + 0.14 * sin(theta * 5.0 + t * 3.0) * smoothstep(0.2, 1.0, t)), c.g, c.b, c.a)
	_loft(s, [
		_r(Vector3(x * 0.95, 0.93, 0.004), 0.104, 0.104, _w([B.HIPS, 0.7, thigh, 0.3]), cloth, {"ao": 0.7}),
		_r(Vector3(x * 1.02, 0.84, 0.0), 0.106, 0.106, _w([B.HIPS, 0.3, thigh, 0.7]), cloth),
		_r(Vector3(x * 1.06, 0.72, -0.004), 0.108, 0.108, _w([thigh, 1.0]), cloth),
		_r(Vector3(x * 1.1, 0.6, -0.008), 0.114, 0.112, _w([thigh, 0.85, shin, 0.15]), cloth),
		_r(Vector3(x * 1.14, 0.5, -0.01), 0.122, 0.118, _w([thigh, 0.5, shin, 0.5]), cloth),
		_r(Vector3(x * 1.16, 0.45, -0.008), 0.126, 0.121, _w([thigh, 0.3, shin, 0.7]), cloth, {"g": 0.5}),
	], {"color_fn": drape_fn, "sides": 16})
	HeroMeshAtelier._band(s, Vector3(x * 1.16, 0.452, -0.008), Vector3.DOWN, 0.128, 0.123, 0.016, _w([thigh, 0.3, shin, 0.7]), cloth)
	var stocking: float = HeroMeshAtelier.MAT_LINEN
	_loft(s, [
		_r(Vector3(x * 1.04, 0.5, -0.008), 0.05, 0.051, _w([thigh, 0.4, shin, 0.6]), stocking),
		_r(Vector3(x * 1.05, 0.39, -0.002), 0.057, 0.058, _w([shin, 1.0]), stocking),
		_r(Vector3(x * 1.06, 0.31, 0.004), 0.049, 0.05, _w([shin, 1.0]), stocking),
		_r(Vector3(x * 1.07, 0.24, 0.01), 0.043, 0.045, _w([shin, 1.0]), stocking),
	], {"subdiv": 2})
	for y: float in [0.415, 0.38, 0.345]:
		var r: float = 0.058 - absf(y - 0.39) * 0.08
		HeroMeshAtelier._band(s, Vector3(x * 1.05, y, -0.002), Vector3.DOWN, r + 0.002, r + 0.003, 0.014, _w([shin, 1.0]), HeroMeshAtelier.MAT_TUNIC)


## A big turned-down soft-leather boot (1.22x round the sole, docs/26 §3): a flat
## stacked sole with a raised heel and a welt, the upper sitting flat on it (a
## low, round toe box, never a potato), a straight shaft and a wide cuff folded
## down to show its paler lining. The sole's underside is a true flat plane at
## the ground, so the boot plants like a boot.
static func _boot(s: HeroMeshAtelier.Sculpt, side: float) -> void:
	var shin: int = B.SHIN_L if side < 0.0 else B.SHIN_R
	var foot: int = B.FOOT_L if side < 0.0 else B.FOOT_R
	var x: float = 0.122 * side
	var on_foot: Dictionary = _w([foot, 1.0])
	var heel_bones: Dictionary = _w([shin, 0.15, foot, 0.85])
	var before: Callable = s.warp
	var k: float = HeroAppearanceResource.YOUTH_EXTREMITY_SCALE
	s.warp = scale_about(Vector3(x, 0.0, 0.03), Vector3(k, k, k))
	var boot: float = HeroMeshAtelier.MAT_BOOT
	# The sole: a flat slab from heel to toe, thicker under the heel, its edge (the welt) standing proud of the upper.
	var flat_fn: Callable = func(_theta: float, _t: float, p: Vector3) -> Vector3:
		return Vector3(p.x, maxf(p.y, 0.0), p.z)
	var sole_dark: Callable = func(_theta: float, _t: float, c: Color) -> Color:
		return Color(c.r * 0.55, c.g, c.b, c.a)
	_loft(s, [
		_r(Vector3(x, 0.017, 0.078), 0.04, 0.017, heel_bones, boot, {"n": 4.0}),
		_r(Vector3(x, 0.017, 0.05), 0.05, 0.017, on_foot, boot, {"n": 4.0}),
		_r(Vector3(x, 0.011, 0.012), 0.047, 0.011, on_foot, boot, {"n": 4.0}),
		_r(Vector3(x, 0.011, -0.05), 0.06, 0.011, on_foot, boot, {"n": 4.0, "g": 0.5}),
		_r(Vector3(x * 0.99, 0.011, -0.105), 0.056, 0.011, on_foot, boot, {"n": 4.0}),
		_r(Vector3(x * 0.98, 0.012, -0.138), 0.038, 0.011, on_foot, boot, {"n": 3.0}),
		_r(Vector3(x * 0.98, 0.013, -0.152), 0.012, 0.009, on_foot, boot, {"n": 2.5}),
	], {"cap_start": true, "cap_end": true, "side": Vector3.RIGHT, "offset_fn": flat_fn, "color_fn": sole_dark, "sides": 16, "proxy": 0.0})
	# The heel's breast: a step where the raised heel meets the waist of the sole.
	_loft(s, [_r(Vector3(x, 0.014, 0.034), 0.042, 0.014, on_foot, boot, {"n": 5.0, "ao": 0.5}),
		_r(Vector3(x, 0.014, 0.03), 0.042, 0.014, on_foot, boot, {"n": 5.0, "ao": 0.5})],
		{"subdiv": 1, "sides": 12, "cap_start": true, "cap_end": true, "side": Vector3.RIGHT, "offset_fn": flat_fn, "color_fn": sole_dark})
	# The upper: soft leather sitting flat on the sole (its underside pressed to the sole's top),
	# rounded over the toe and the instep, the counter cupping the heel.
	var sole_top: float = 0.021
	var seat_fn: Callable = func(_theta: float, _t: float, p: Vector3) -> Vector3:
		return Vector3(p.x, maxf(p.y, sole_top), p.z)
	_loft(s, [
		_r(Vector3(x, 0.07, 0.066), 0.044, 0.05, heel_bones, boot, {"ao": 0.75}),
		_r(Vector3(x, 0.07, 0.03), 0.051, 0.054, on_foot, boot),
		_r(Vector3(x, 0.054, -0.035), 0.053, 0.045, on_foot, boot),
		_r(Vector3(x * 0.99, 0.044, -0.085), 0.05, 0.036, on_foot, boot, {"g": 0.35}),
		_r(Vector3(x * 0.985, 0.04, -0.12), 0.04, 0.03, on_foot, boot, {"g": 0.6}),
		_r(Vector3(x * 0.98, 0.038, -0.14), 0.02, 0.02, on_foot, boot, {"g": 0.8}),
	], {"n": 2.4, "cap_start": true, "cap_end": true, "side": Vector3.RIGHT, "offset_fn": seat_fn, "sides": 18})
	# The welt: a stitched rim where the upper meets the sole.
	HeroMeshAtelier._band(s, Vector3(x * 0.99, sole_top + 0.002, -0.03), Vector3.UP, 0.055, 0.105, 0.006, on_foot, HeroMeshAtelier.MAT_LEATHER)
	# The shaft, straight with a soft wrinkle at the ankle.
	var slouch_fn: Callable = func(theta: float, t: float, c: Color) -> Color:
		return Color(c.r * (0.88 + 0.12 * cos(theta * 2.0 + t * 14.0)), c.g, c.b, c.a)
	_loft(s, [
		_r(Vector3(x, 0.08, 0.034), 0.046, 0.05, _w([shin, 0.3, foot, 0.7]), boot),
		_r(Vector3(x, 0.115, 0.026), 0.047, 0.05, _w([shin, 0.75, foot, 0.25]), boot),
		_r(Vector3(x * 1.01, 0.17, 0.016), 0.048, 0.05, _w([shin, 1.0]), boot),
		_r(Vector3(x * 1.01, 0.225, 0.008), 0.05, 0.051, _w([shin, 1.0]), boot),
	], {"subdiv": 2, "color_fn": slouch_fn})
	# The wide cuff folded down over the shaft (asymmetric slouch on the left boot), its lighter lining out,
	# plus a buckled ankle strap and brass stud.
	var cuff_drop: float = -0.009 if side < 0.0 else 0.0
	_loft(s, [
		_r(Vector3(x * 1.01, 0.232 + cuff_drop, 0.008), 0.05, 0.051, _w([shin, 1.0]), HeroMeshAtelier.MAT_LEATHER, {"g": 0.7}),
		_r(Vector3(x * 1.01, 0.236 + cuff_drop, 0.008), 0.063, 0.064, _w([shin, 1.0]), HeroMeshAtelier.MAT_LEATHER, {"g": 0.9}),
		_r(Vector3(x * 1.01, 0.205 + cuff_drop, 0.01), 0.067, 0.068, _w([shin, 1.0]), HeroMeshAtelier.MAT_LEATHER),
		_r(Vector3(x * 1.01, 0.18 + cuff_drop, 0.012), 0.066, 0.067, _w([shin, 1.0]), HeroMeshAtelier.MAT_LEATHER, {"g": 0.55}),
		_r(Vector3(x * 1.01, 0.176 + cuff_drop, 0.012), 0.054, 0.055, _w([shin, 1.0]), HeroMeshAtelier.MAT_LEATHER, {"ao": HeroMeshAtelier.UNDER_LIP_AO}),
	], {"subdiv": 2, "sides": 16})
	var ankle_bones: Dictionary = _w([shin, 0.5, foot, 0.5])
	HeroMeshAtelier._band(s, Vector3(x, 0.095, 0.028), Vector3.UP, 0.05, 0.054, 0.012, ankle_bones, HeroMeshAtelier.MAT_LEATHER)
	HeroMeshAtelier._stud(s, Vector3(x + side * 0.05, 0.095, 0.028), Vector3(side, 0.0, 0.0), 0.007, ankle_bones, HeroMeshAtelier.MAT_BRASS)
	s.warp = before


# --- Belt, hood and cape --------------------------------------------------------------------------

static func _belt_cape() -> ArrayMesh:
	var s: HeroMeshAtelier.Sculpt = HeroMeshAtelier.Sculpt.new(true)
	var hips: Dictionary = _w([B.HIPS, 1.0])
	# A plain leather belt over the waistband, a tin buckle and a small drawstring pouch at the right hip.
	_loft(s, [
		_r(Vector3(0.0, 0.952, 0.0), 0.166, 0.124, hips, HeroMeshAtelier.MAT_LEATHER, {"ao": HeroMeshAtelier.UNDER_LIP_AO}),
		_r(Vector3(0.0, 0.957, 0.0), 0.172, 0.13, hips, HeroMeshAtelier.MAT_LEATHER, {"g": 0.7}),
		_r(Vector3(0.0, 0.983, 0.0), 0.168, 0.128, hips, HeroMeshAtelier.MAT_LEATHER, {"g": 0.7}),
		_r(Vector3(0.0, 0.988, 0.0), 0.162, 0.122, hips, HeroMeshAtelier.MAT_LEATHER, {"ao": HeroMeshAtelier.UNDER_LIP_AO}),
	], {"subdiv": 1, "sides": 22, "n": 2.4})
	HeroMeshAtelier._buckle(s, Vector3(0.0, 0.97, -0.133), hips, Vector3.RIGHT)
	# The drawstring pouch hangs at the right side of the belt, outboard of the thigh (it rode the front of the thigh and clipped on the stride).
	HeroMeshAtelier._ellipsoid(s, Vector3(0.188, 0.925, 0.03), Vector3(0.024, 0.038, 0.03), hips, HeroMeshAtelier.MAT_LEATHER, Vector3.DOWN, {"g": 0.4})
	HeroMeshAtelier._ellipsoid(s, Vector3(0.188, 0.962, 0.03), Vector3(0.016, 0.008, 0.02), hips, HeroMeshAtelier.MAT_ROPE, Vector3.UP)
	_hood_folds(s)
	_cape(s)
	return s.commit(&"mesh_belt_cloak")


## Heavy woad-dyed blue wool cloak, sculpted back hood, and weathered bronze penannular ring-brooch
## (ground-truth turnaround sheet): thick double-sided hand-loomed wool (0.018 m thick), pinned at the
## right shoulder with a bronze ring-brooch and open in an asymmetric V down the front.
static func _hood_folds(s: HeroMeshAtelier.Sculpt) -> void:
	var span: float = 2.45
	var thick: float = 0.018
	var arc_fn: Callable = func(theta: float, _t: float, w: float, d: float) -> Vector2:
		var outer: bool = theta < PI
		var phi: float = lerpf(-span, span, theta / PI) if outer else lerpf(span, -span, (theta - PI) / PI)
		var rw: float = w + (thick if outer else -thick)
		var rd: float = d + (thick if outer else -thick)
		return Vector2(rw * sin(phi), -rd * cos(phi))
	var dag_fn: Callable = func(theta: float, t: float, p: Vector3) -> Vector3:
		var across: float = fmod(theta, PI) / PI
		var outward: Vector3 = Vector3(p.x, 0.0, p.z - 0.012).normalized()
		var fold: float = sin(across * PI * 7.0 + 0.35) * 0.014 * smoothstep(0.2, 1.0, t)
		var lifted: Vector3 = p + outward * fold
		# Front-opening asymmetric V sweep from the right-shoulder bronze brooch.
		var front_open: float = smoothstep(0.32, 0.0, absf(across - 0.5) if p.z > 0.0 else 1.0)
		if p.z < -0.02:
			var v_cut: float = smoothstep(0.08, 0.24, absf(p.x))
			lifted.y += (1.0 - v_cut) * 0.14 * smoothstep(0.35, 1.0, t)
		var _unused: float = front_open
		return lifted
	var weights: Callable = func(point: Vector3, _t: float, bones: Dictionary) -> Dictionary: return shoulder_weights(point, bones)
	# Thick wrapped woad-wool throat cowl and shoulder mantle draping cleanly past the upper arms.
	_loft(s, [
		_r(Vector3(0.0, 1.442, 0.016), 0.088, 0.088, _w([B.CHEST, 0.35, B.NECK, 0.65]), HeroMeshAtelier.MAT_COAT, {"g": 0.65}),
		_r(Vector3(0.0, 1.422, 0.014), 0.152, 0.122, _w([B.CHEST, 0.75, B.NECK, 0.25]), HeroMeshAtelier.MAT_COAT, {"g": 0.45}),
		_r(Vector3(0.0, 1.398, 0.012), 0.218, 0.144, _w([B.CHEST, 1.0]), HeroMeshAtelier.MAT_COAT),
		_r(Vector3(0.0, 1.355, 0.012), 0.268, 0.162, _w([B.CHEST, 1.0]), HeroMeshAtelier.MAT_COAT),
		_r(Vector3(0.0, 1.245, 0.018), 0.300, 0.178, _w([B.CHEST, 1.0]), HeroMeshAtelier.MAT_COAT),
		_r(Vector3(0.0, 1.060, 0.024), 0.320, 0.188, _w([B.CHEST, 0.5, B.SPINE, 0.5]), HeroMeshAtelier.MAT_COAT, {"g": 0.55, "ao": HeroMeshAtelier.UNDER_LIP_AO}),
	], {"sides": 32, "subdiv": 2, "section": arc_fn, "proxy": 0.0, "offset_fn": dag_fn, "weight_at": weights})
	# Full sculpted triangular-draped woad-wool hood resting on the upper back (seen in Profile and Back views).
	var chest_bones: Dictionary = _w([B.CHEST, 1.0])
	_loft(s, [
		_r(Vector3(0.0, 1.448, 0.095), 0.138, 0.048, _w([B.CHEST, 0.7, B.NECK, 0.3]), HeroMeshAtelier.MAT_COAT, {"g": 0.55}),
		_r(Vector3(0.0, 1.41, 0.158), 0.152, 0.068, chest_bones, HeroMeshAtelier.MAT_COAT, {"g": 0.45}),
		_r(Vector3(0.0, 1.355, 0.198), 0.128, 0.064, chest_bones, HeroMeshAtelier.MAT_COAT),
		_r(Vector3(0.0, 1.295, 0.222), 0.078, 0.048, chest_bones, HeroMeshAtelier.MAT_COAT, {"g": 0.5}),
		_r(Vector3(0.0, 1.248, 0.232), 0.026, 0.024, chest_bones, HeroMeshAtelier.MAT_COAT, {"g": 0.7, "ao": 0.75}),
	], {"n": 2.3, "sides": 18, "subdiv": 2, "cap_start": true, "cap_end": true})
	# Weathered Bronze Penannular Ring-Brooch (Celtic ring clasp + diagonal pin) on the right collarbone (+X).
	var brooch_center: Vector3 = Vector3(0.096, 1.388, -0.118)
	var brooch_ring: Array[Dictionary] = []
	for idx: int in 15:
		var a: float = lerpf(0.22, TAU - 0.22, float(idx) / 14.0)
		var pt: Vector3 = brooch_center + Vector3(cos(a) * 0.027, sin(a) * 0.027, -0.004 * sin(a))
		brooch_ring.append(_r(pt, 0.0055, 0.0055, chest_bones, HeroMeshAtelier.MAT_BRASS, {"g": 0.95}))
	_loft(s, brooch_ring, {"sides": 8, "subdiv": 2, "cap_start": true, "cap_end": true, "side": Vector3.FORWARD})
	# The brooch's bronze pin piercing diagonally across the ring.
	_loft(s, [
		_r(brooch_center + Vector3(-0.026, 0.022, -0.006), 0.004, 0.004, chest_bones, HeroMeshAtelier.MAT_BRASS, {"g": 1.0}),
		_r(brooch_center + Vector3(0.03, -0.026, -0.005), 0.0022, 0.0022, chest_bones, HeroMeshAtelier.MAT_BRASS, {"g": 1.0}),
	], {"sides": 6, "subdiv": 1, "cap_start": true, "cap_end": true})


## The heavy woad-dyed wool back & flank cloak on Cloak_01..03 (ground-truth turnaround sheet):
## thick solidified double-sided slab (0.016 m), wrapping behind both arms down to mid-thigh level.
static func _cape(s: HeroMeshAtelier.Sculpt) -> void:
	var path: Array[Dictionary] = [
		_r(Vector3(0.0, 1.41, 0.108), 0.22, 0.0, _w([B.CHEST, 1.0]), HeroMeshAtelier.MAT_COAT),
		_r(Vector3(0.0, 1.32, 0.136), 0.265, 0.0, _w([B.CHEST, 0.3, B.CLOAK_01, 0.7]), HeroMeshAtelier.MAT_COAT),
		_r(Vector3(0.0, 1.18, 0.156), 0.31, 0.0, _w([B.CLOAK_01, 1.0]), HeroMeshAtelier.MAT_COAT),
		_r(Vector3(0.0, 1.03, 0.172), 0.34, 0.0, _w([B.CLOAK_01, 0.5, B.CLOAK_02, 0.5]), HeroMeshAtelier.MAT_COAT),
		_r(Vector3(0.0, 0.87, 0.184), 0.36, 0.0, _w([B.CLOAK_01, 0.2, B.CLOAK_02, 0.8]), HeroMeshAtelier.MAT_COAT, {"g": 0.6}),
	]
	var slab_fn: Callable = func(theta: float, _t: float, w: float, _d: float) -> Vector2:
		var arc_radius: float = 0.24
		var reach: float = w / arc_radius
		var thick: float = 0.016
		var outer: bool = theta < PI
		var phi: float = lerpf(-reach, reach, theta / PI) if outer else lerpf(reach, -reach, (theta - PI) / PI)
		var r: float = arc_radius + thick if outer else arc_radius - thick
		return Vector2(r * sin(phi), arc_radius - r * cos(phi))
	var lining_fn: Callable = func(theta: float, _t: float, c: Color) -> Color:
		return c if theta < PI else Color(c.r * 0.82, c.g, HeroMeshAtelier.MAT_TABARD, c.a)
	var hem_fn: Callable = func(theta: float, t: float, p: Vector3) -> Vector3:
		var u: float = fmod(theta, PI) / PI
		var fold: float = sin(u * PI * 7.0 + 0.4) * 0.012 * smoothstep(0.15, 1.0, t)
		var hem_k: float = smoothstep(0.8, 1.0, t)
		var fray: float = 0.008 * cos(u * PI * 15.0) * hem_k
		return p + Vector3(0.0, fray, fold)
	_loft(s, path, {"sides": 28, "proxy": 0.0, "section": slab_fn, "color_fn": lining_fn, "offset_fn": hem_fn})
