## A hero, drawn and moved (19_HERO_CHARACTER_ART_AND_ANIMATION_RIG_GDD.md):
## the canonical 24-bone skeleton (HeroRigBuilder) wearing five continuous
## skinned surfaces sculpted for their Calling and coat (HeroMeshAtelier) in the
## Three-Value Harmony shader (storybook_hero_atelier.gdshader), its tiered
## weapon in the MainHandSocket (the bow in the OffHandSocket), and its kit on
## the BackStowSocket and HipSatchelSocket:
##   the Shield-Sworn    a kettle-cap, broad warden pauldrons and a banded
##                       oak-and-brass Greatshield on the off forearm
##   the Wayfarers       a hood, asymmetric hewing pauldrons, a quiver for the
##                       bow (and on a Stout Heart, a buckler-targe on the back)
##   the Lantern-Bearers a feather-hat, a saffron stole and a brass
##                       Tether-Lantern at the hip that really glows
## Every hero carries the Scribe Vellum Satchel at the hip, its flap opening for
## a card. Each tick HeroCombatAnimator poses the skeleton frame-locked to the
## action, and StorybookKinematicsModifier3D layers the cloak, beard, lean,
## foot-plant, grip, look-at and hit-stop on top. Out of a fight for 4 s the
## weapon goes on the back.
##
## Drop a model at res://assets/models/<class_id>.glb or
## res://assets/models/heroes/<calling_id>.glb and it's shown instead.
##
## It also shows what a hero's power just did (11_COMBAT_ONBOARDING_AND_FEEL_GDD.md
## §4.2, §6): R and L+R swell the weapon to 2x (2.4x) in its Sign's colour, or
## warm ivory-gold un-inked; a Flow-Link Pulse rings the waist white-gold; and
## a new trail level unfurls a Saffron-Gold Wayfarer Pennant overhead.
##
## And Sign-Flow's looks (14_SIGN_FLOW_AND_GRIMOIRE_UX_GDD.md §2, §5): the
## Hearth-Rite holds the weapon at 1.35x, glowing in its Place-Card's tint; a
## Sign-Flow cast flares it to 2.0x for 600 ms; a coat keeps a soft rim of its
## Sign. A Ward-Mantle wraps the shoulders in a ring of the Sign's crest, and a
## Lantern-Tether circles the hero with three glowing motes. The coat's Sign
## lights the hero's Maker-Seal veins; the solo Dread-Chill window frosts their
## boots and The Lantern's Promise warms their rim.
##
## And the card choreography (14 GDD §8), played on every peer:
## - the Overhead Pocket Blessing (the Hearth-Rite): the weapon is lowered and
##   put away, the right hand draws a glowing vellum card (0.18 x 0.26 m) from
##   the coat pocket and raises it overhead, never above 2.5 m, while a column
##   of the Sign's ink pours down round the hero; the card goes back in the
##   pocket and the weapon is drawn again, glowing at 1.35x;
## - the Offhand Pocket-Draw (a Sign-Flow cast): the off hand flicks the card
##   out of the pocket and sweeps it along the weapon as it ignites at 2.0x.
##
## And the Seal-and-Tuck Grimoire (docs/everwood_equipment_grimoire_architecture.md
## Part II §2.1, §3.2, §4.2, §6.6), driven by the hero's EquipmentSealComponent:
## - the Wingfeather youth proportions (apply_wingfeather_youth_proportions):
##   a 14-year-old's silhouette read from the 4.8 m camera, the head 1.22x,
##   the hands 1.28x, the boots 1.18x and the weapon 1.25x, with a Male Youth's
##   wider shoulders or a Female Youth's flared mantle, all as bone pose scales
##   on the same 24-bone rig;
## - the seven material tiers and the three pressed seals
##   (apply_equipment_tier_and_seals): one equipment_seal.gdshader, washed over
##   the sculpted weapon as a next_pass and worn by a buckler crest and a mantle
##   band, no new mesh per tier;
## - the Pocket-Pull flourish (play_pocket_pull_flourish): 18 frames (0.30 s)
##   in the hero's own space, the off hand to the pouch, a 1.6x card raised
##   overhead (never above 2.5 m), then slammed into the weapon as every seal
##   flares. It never touches a Camera3D.
class_name ActorVisuals
extends Node3D

enum Choreography { NONE, OVERHEAD_BLESSING, POCKET_DRAW, POCKET_PULL }

signal pocket_pull_started(card_id: StringName, slot_index: int)
signal pocket_pull_completed(card_id: StringName, slot_index: int)

const MODEL_FOLDER: String = "res://assets/models/"
## The Seal-and-Tuck Grimoire's master equipment shader.
const SEAL_SHADER: Shader = preload("res://src/actors/shaders/equipment_seal.gdshader")
const GLYPH_SEAL_SHADER: Shader = preload("res://src/actors/scribe_seal.gdshader")
const SHACKLE_HARNESS_SHADER: Shader = preload("res://src/actors/shaders/shackle_harness.gdshader")
const SHACKLE_DECAL_SHADER: Shader = preload("res://src/actors/shaders/shackle_seal_decal.gdshader")
const GILT_TRIM_COLOR: Color = Color(0.92, 0.74, 0.32)
## Shackled Beast Four-Sign palette, Glimmer-Spot emissive level, and seal re-stamp timing.
const SHACKLE_SIGN_COLORS: Dictionary[int, Color] = {
	ScribeSignResource.Sign.NONE: Color(0.9, 0.9, 0.9),
	ScribeSignResource.Sign.SIGN_IRON_ROOT: Color("#D9822B"),
	ScribeSignResource.Sign.SIGN_RIME_GALE: Color("#4BC4E5"),
	ScribeSignResource.Sign.SIGN_WARM_HEARTH: Color("#F26419"),
	ScribeSignResource.Sign.SIGN_STAR_TIDE: Color("#5C4AE4"),
}
const SHACKLE_DARK_INK_COLOR: Color = Color(0.14, 0.13, 0.16, 1.0)
const SHACKLE_DECAL_SIZE: Vector2 = Vector2(0.5, 0.5)
const SHACKLE_GLIMMER_EMISSIVE: float = 2.8
const SHACKLE_DEFAULT_EMISSIVE: float = 1.35
const SHACKLE_DECAL_DEFAULT_EMISSIVE: float = 0.55
const SHACKLE_UPRIGHT_EMISSIVE: float = 1.65
const SHACKLE_RESTAMP_DURATION: float = 0.25
## The Pocket-Pull: 18 frames at 60 fps, the card at 1.6x overhead with its top under 2.5 m,
## the seals flaring to 2.2 then settling to a 0.75 afterglow that fades away.
const POCKET_PULL_DURATION_SEC: float = 0.30
const POCKET_PULL_FRAMES: int = 18
const POCKET_PULL_CARD_SCALE: float = 1.6
const POCKET_PULL_CARD_HEIGHT: float = 2.15
const POCKET_PULL_CARD_CAP: float = 2.5
const POCKET_PULL_FLARE: float = 2.2
const POCKET_PULL_AFTERGLOW: float = 0.75
const AFTERGLOW_FADE_PER_SEC: float = 0.5
## The Wingfeather youth rig (§2.1): 5.5 heads tall, read from the 4.8 m camera.
const YOUTH_HEADS_TALL: float = 5.5
const YOUTH_HEAD_SCALE: Vector3 = Vector3(1.22, 1.22, 1.22)
const YOUTH_HAND_SCALE: Vector3 = Vector3(1.28, 1.28, 1.28)
const YOUTH_FOOT_SCALE: Vector3 = Vector3(1.18, 1.18, 1.18)
const YOUTH_WEAPON_SCALE: Vector3 = Vector3(1.25, 1.25, 1.25)
const YOUTH_MALE_SHOULDER: Vector3 = Vector3(1.04, 1.0, 1.0)
const YOUTH_FEMALE_SHOULDER: Vector3 = Vector3(0.96, 1.0, 1.0)
const YOUTH_MALE_MANTLE: Vector3 = Vector3(1.0, 1.0, 1.0)
const YOUTH_FEMALE_MANTLE: Vector3 = Vector3(1.08, 1.0, 1.08)
## The seal shader over the sculpted weapon: how much of the tier's tint washes the sculpt.
const WEAPON_SEAL_BLEND: float = 0.35
## The buckler crest on the off hand and the mantle band at the collar (one mesh each, every tier).
const CREST_RADIUS: float = 0.075
const CREST_THICKNESS: float = 0.012
const MANTLE_BAND_RADIUS: float = 0.25
const MANTLE_BAND_WIDTH: float = 0.045
const MANTLE_BAND_RISE: float = 0.17
const LANTERN_GLOW: Color = Color(1.0, 0.78, 0.4)
const VELLUM_COLOR: Color = Color(0.97, 0.93, 0.8)
const LANTERN_SWAY: float = 0.25
## Sprinting (K1): past this share of the hero's run pace, the lean may reach this far past a run's.
const SPRINT_LEAN_FROM: float = 1.2
const SPRINT_LEAN_REACH: float = 1.5
## The five skinned surfaces' nodes, in HeroMeshAtelier.REGIONS order.
const REGION_NODES: Array[String] = ["HeadHeritage", "TorsoCoat", "PauldronsTabard", "LimbsBoots", "BeltCloak"]
## Martial Imbuement's silhouette (11 GDD §4.2, Layer 2): R swells the weapon to
## 2x, L+R to 2.4x, over the 450 ms the skill channels, rimmed in its Sign's
## colour (or warm ivory-gold un-inked). It swells in the first 15% and
## settles in the last 20%.
const CHANNEL_TIME: float = 0.45
const CHANNEL_SCALE: float = 2.0
const ULT_CHANNEL_SCALE: float = 2.4
## Golden Ratio (φ = 1.618) silhouette scaling for 3-Beat Combo Finishers and Heavy swings.
const PHI: float = 1.618034
const COMBO_FINISHER_SCALE: float = 1.618
const HEAVY_SWING_SCALE: float = 1.35
const CHANNEL_RISE: float = 0.15
const CHANNEL_FALL: float = 0.8
const CHANNEL_GLOW: float = 1.6
const UNINKED_CHANNEL_COLOR: Color = Color(1.0, 0.9, 0.62)
## The Flow-Link Pulse ring at the waist.
const FLOW_RING_TIME: float = 0.35
const FLOW_RING_RADIUS: float = 1.1
const FLOW_RING_HEIGHT: float = 0.95
## The Wayfarer Pennant (11 GDD §6): Saffron-Gold, 2.4 m above the head, 3 s.
const PENNANT_TIME: float = 3.0
const PENNANT_HEIGHT: float = 2.4
const PENNANT_UNFURL: float = 0.4
const PENNANT_COLOR: Color = Color(0.98, 0.72, 0.18)
const OAK_COLOR: Color = Color(0.46, 0.31, 0.18)
## Sign-Flow (SignFlowComponent.CoatLook): the tuck's steady size and glow, the flare's peak, the coat's soft rim.
const TRAIL_TUCK_SCALE: float = 1.35
const TRAIL_TUCK_GLOW: float = 0.6
const SIGN_FLOW_FLARE_SCALE: float = 2.0
const SIGN_FLOW_FLARE_TIME: float = 0.6
const COAT_GLOW: float = 0.35
## The flare rises over this share of its time and falls over the last share.
const FLARE_RISE: float = 0.1
const FLARE_FALL: float = 0.85
const MANTLE_HEIGHT: float = 1.42
const MANTLE_RADIUS: float = 0.62
const MOTE_HEIGHT: float = 1.0
const MOTE_RADIUS: float = 0.72
const MOTE_SIZE: float = 0.08
const MOTE_SPIN: float = 2.2
## The card choreography (14 GDD §8).
const CARD_SIZE: Vector3 = Vector3(0.18, 0.26, 0.01)
const CARD_GLOW: float = 3.2
## A rim of the Sign's colour round the card, so it reads from the split-screen camera.
const CARD_HALO: float = 0.08
## The card sits this far past the wrist, along the hand.
const CARD_IN_HAND: float = 0.17
const BLESSING_TIME: float = 1.5
const POCKET_DRAW_TIME: float = 0.42
## The ink column pours from here (the 3.2 m sightline cap stays clear above it) to the ground.
const INK_COLUMN_TOP: float = 2.5
const INK_COLUMN_RADIUS: float = 0.55
## The vein glow of each Sign-Flow look on the hero's Maker-Seal veins (0 to 2.4).
const TUCK_VEIN_GLOW: float = 1.2
const COAT_VEIN_GLOW: float = 0.8
const FLARE_VEIN_GLOW: float = 2.4
## A two-hander's off-hand grip slides from high on the haft (ready, wind-up)
## down beside the right hand as the blow lands (§3.2).
const GRIP_HIGH: Dictionary[int, float] = {EquipmentItemResource.WeaponType.HEAVY_AXE: 0.62, EquipmentItemResource.WeaponType.STAFF: 0.46}
const GRIP_LOW: Dictionary[int, float] = {EquipmentItemResource.WeaponType.HEAVY_AXE: 0.2, EquipmentItemResource.WeaponType.STAFF: 0.28}
## A weapon stowed on the back: across it diagonally, its edge out.
const STOW_BASIS: Basis = Basis(Vector3(-0.83, 0.56, 0.0), Vector3(0.56, 0.83, 0.0), Vector3(0.0, 0.0, -1.0))
## How far behind the chest the back's gear rides: out past the cloak lying flat
## on the back, so the two never cross (13_PLAYTEST §2.8; it was 0.27 m).
const BACK_GEAR_DEPTH: float = 0.31
## The greatshield on the off forearm: turned so its long side runs across the
## arm, set 11 cm out and 10 cm toward the wrist (13_PLAYTEST §2.7; it ran along
## the arm, its edge reaching back past the elbow into the shoulder and chest).
const SHIELD_ON_FOREARM: Transform3D = Transform3D(Basis(Vector3.RIGHT, PI * 0.5), Vector3(-0.11, -0.1, 0.04))
## The Sign-stone's float and turn.
const STONE_BOB: float = 0.012
const STONE_SPIN: float = 2.0
## The Level 1 youth (21_WINGFEATHER_YOUTH_HERO.md): the satchel rides
## closer on the youth's slimmer hip; the Tier 1 tool and its quiver or shield
## stay tucked away out of a fight and pop into hand over DRAW_POP_TIME.
const YOUTH_SATCHEL_AT: Vector3 = Vector3(-0.25, -0.06, 0.12)
## The girl's satchel rides a little further out, clear of her flared skirt.
const YOUTH_GIRL_SATCHEL_AT: Vector3 = Vector3(-0.272, -0.06, 0.12)
## The youth's satchel and quiver are a little smaller and further out (docs/26 §3: nothing passes through anything).
const YOUTH_SATCHEL_SCALE: float = 0.85
const YOUTH_QUIVER_EXTRA_DEPTH: float = 0.06
const DRAW_POP_TIME: float = 0.16
## Feet look for the ground this far above and below them.
const GROUND_PROBE_UP: float = 0.5
const GROUND_PROBE_DOWN: float = 0.9
const GROUND_MAX_STEP: float = 0.4

var actor: ActorBase
## Every material on the hero, lit together by a hit flash.
var materials: Array[Material] = []
## A dropped-in .glb model in use instead of the sculpted hero, if there is one.
var model: Node3D
## The sculpted hero: its look, skeleton, surfaces, motion and animation.
var appearance: HeroAppearanceResource
var skeleton: Skeleton3D
var body_material: ShaderMaterial
var surfaces: Array[MeshInstance3D] = []
var kinematics: StorybookKinematicsModifier3D
var animator: HeroCombatAnimator
## What the sculpt put on this hero, by part (headgear, beard, pauldrons, coat, props...).
var features: Dictionary = {}

var _lantern: Node3D
var _satchel_flap: Node3D
var _age: float = 0.0
## The weapon in hand (ActorBase's prop) and its mount on the hand socket.
var _weapon: Node3D
var _weapon_item: EquipmentItemResource
var _weapon_mount: Node3D
var _weapon_pivot: Vector3 = Vector3.ZERO
var _weapon_materials: Array[Material] = []
var _sign_stone: MeshInstance3D
var _channel_action: StringName = &""
var _channel_left: float = 0.0
var _channel_peak: float = 1.0
var _channel_color: Color = UNINKED_CHANNEL_COLOR
var _channel_lit: float = 0.0
var _pennant: Node3D
var _coat_look: int = SignFlowComponent.CoatLook.CLEAR
var _coat_ink: Color = UNINKED_CHANNEL_COLOR
var _coat_ambient: Color = UNINKED_CHANNEL_COLOR
var _coat_mode: int = ScribeCardResource.ManifestationMode.WEAPON_COAT
var _coat_left: float = 0.0
var _flare_left: float = 0.0
var _flare_ink: Color = UNINKED_CHANNEL_COLOR
var _mantle: Node3D
var _motes: Node3D
var _guard_arc: MeshInstance3D
var _guard_arc_material: StandardMaterial3D
var _guard_block_flash: float = 0.0
var _choreo: Choreography = Choreography.NONE
var _choreo_time: float = 0.0
var _choreo_color: Color = UNINKED_CHANNEL_COLOR
var _card: MeshInstance3D
var _card_material: StandardMaterial3D
var _ink_column: MeshInstance3D
var _ink_material: StandardMaterial3D
## How high the card's top edge rose in the last choreography (metres above the feet).
var _card_peak: float = 0.0
var _played: Dictionary[int, int] = {}
var _stowed: bool = false
## A shield, a quiver or a targe rides on the back.
var _back_gear: bool = false
var _grip_slide: float = 0.0
var _frost: float = 0.0
var _warmth: float = 0.0
var _hit_stop_left: float = 0.0
var _hit_stop_total: float = 0.0
## The youth's fight-only kit (a quiver, a shield), hidden with the tool while calm.
var _combat_kit: Array[Node3D] = []
## The boy youth's sculpted hip-sword (visible while calm/exploring, hidden while attacking with a drawn weapon).
var _hip_sword: MeshInstance3D = null
## 1 just drawn, easing to 0: the tool grows into the youth's hand.
var _draw_pop: float = 0.0

## Whether an Unsworn player hero is drawn as the Level 1 youth (tests of the adult heroes on the trail turn it off).
static var youth_heroes: bool = true

## The Seal-and-Tuck Grimoire: the shield on the off hand, the three seal
## materials (the weapon's is a next_pass over the sculpt), the crest and band
## they paint, the youth scales in force, and the Pocket-Pull in flight.
var _shield: Node3D
var _weapon_seal_pass: ShaderMaterial
var _offhand_seal_material: ShaderMaterial
var _mantle_seal_material: ShaderMaterial
var _offhand_crest: MeshInstance3D
var _mantle_band: MeshInstance3D
var _overhead_card: MeshInstance3D
var _current_youth_scales: Dictionary = {}
var _body_type: int = -1
var _applied_tier_id: StringName = &""
var _seal_state: Dictionary = {}
var _is_flourishing: bool = false
var _flourish_card: StringName = &""
var _flourish_slot: int = -1
var _seal_flare: float = 0.0
var _seal_flare_shown: float = -1.0
var _pocket_pulls: int = 0
## Procedural Shackled Beast harness, inverted Maker-Seal decal, collision, and shatter FX.
var _shackle_resource: ShackledBeastResource
var _shackle_anchor: Node3D
var _shackle_collar: Node3D
var _shackle_clasp: Node3D
var _shackle_decal: MeshInstance3D
var _shackle_material: ShaderMaterial
var _shackle_decal_material: ShaderMaterial
var _shackle_collider: StaticBody3D
var _shackle_collision_shape: CollisionShape3D
var _shackle_particles: GPUParticles3D
var _shackle_detached: Array[Node3D] = []
var _shackle_glimmer_active: bool = false
var _shackle_upright: bool = false
var _shackle_shattered: bool = false


static func model_path(id: StringName) -> String:
	return MODEL_FOLDER + String(id) + ".glb"


## Whether a model was dropped in for this class, item or creature id.
static func has_model(id: StringName) -> bool:
	return id != &"" and ResourceLoader.exists(model_path(id))


## The dropped-in model for `id`, ready to add, or null.
static func load_model(id: StringName) -> Node3D:
	if not has_model(id):
		return null
	var scene: PackedScene = load(model_path(id)) as PackedScene
	return scene.instantiate() as Node3D if scene != null else null


func setup(for_actor: ActorBase) -> void:
	actor = for_actor
	name = "Puppet"


func _ready() -> void:
	rebuild()


func _exit_tree() -> void:
	for detached: Node3D in _shackle_detached:
		if is_instance_valid(detached):
			detached.queue_free()
	_shackle_detached.clear()
	if is_instance_valid(_shackle_particles):
		_shackle_particles.queue_free()
		_shackle_particles = null


## Whether this hero is the sculpted 24-bone rig (not a dropped-in model).
func has_rig() -> bool:
	return is_instance_valid(skeleton)


## Builds the hero for the actor's current loadout (again after a Scribe Desk swap or a new Calling).
func rebuild() -> void:
	if actor == null or actor.is_boss():
		return
	for child: Node in get_children():
		remove_child(child)
		child.queue_free()
	materials.clear()
	surfaces.clear()
	features.clear()
	skeleton = null
	kinematics = null
	animator = null
	_lantern = null
	_satchel_flap = null
	_card = null
	_ink_column = null
	_weapon = null
	_weapon_mount = null
	_sign_stone = null
	_shield = null
	_offhand_crest = null
	_mantle_band = null
	_overhead_card = null
	_guard_arc = null
	_guard_arc_material = null
	_guard_block_flash = 0.0
	_applied_tier_id = &""
	_stowed = false
	_back_gear = false
	_combat_kit.clear()
	_hip_sword = null
	_draw_pop = 0.0
	_choreo = Choreography.NONE
	var loadout: ClassLoadoutResource = actor.loadout
	var column: int = Callings.resolve(loadout.class_id, loadout.calling)
	if is_youth_seat():
		appearance = ArsenalCatalog.current.youth_appearance_for_seat(loadout.class_id, actor.party_slot, youth_style_for_seat())
	else:
		appearance = ArsenalCatalog.current.hero_appearance_for_seat(loadout.class_id, column, actor.party_slot)
	model = load_model(loadout.class_id)
	if model == null:
		model = HeroMeshAtelier.hero_override(appearance)
	if model != null:
		add_child(model)
		return
	var row: int = Callings.fellowship_row(loadout.class_id)
	# Trim and tabard in the Secondary Calling's colour (its SecondaryCallingResource).
	var calling: SecondaryCallingResource = Callings.secondary(column)
	var trim: Color = calling.trim_color if calling != null else Callings.UNSWORN_TRIM
	var coat: StringName = loadout.armor.item_id if loadout.armor != null else &"ranger_leather"
	if appearance.is_youth():
		# The youth has no tabard: the trim slot paints the knee patch and the cape's lining.
		trim = appearance.patch_color
	skeleton = HeroRigBuilder.build_hero_skeleton()
	if appearance.is_youth():
		skeleton.scale = Vector3.ONE * HeroAppearanceResource.YOUTH_SKELETON_SCALE
	add_child(skeleton)
	body_material = HeroMeshAtelier.hero_material(appearance, trim)
	materials.append(body_material)
	var meshes: Array[ArrayMesh] = HeroMeshAtelier.build_hero_surfaces(appearance, coat)
	for index: int in meshes.size():
		var surface: MeshInstance3D = MeshInstance3D.new()
		surface.name = REGION_NODES[index]
		surface.mesh = meshes[index]
		surface.skin = HeroRigBuilder.skin_of(skeleton)
		surface.material_override = body_material
		skeleton.add_child(surface)
		surface.skeleton = surface.get_path_to(skeleton)
		surfaces.append(surface)
	_build_kit(row, loadout)
	kinematics = StorybookKinematicsModifier3D.new()
	kinematics.name = "StorybookKinematics"
	skeleton.add_child(kinematics)
	animator = HeroCombatAnimator.new()
	animator.setup(actor, skeleton)
	animator.youth = appearance.is_youth()
	animator.youth_girl = appearance.is_youth() and appearance.youth_style == HeroAppearanceResource.YOUTH_GIRL
	add_child(animator)
	features = {
		"calling": appearance.calling_id, "headgear": appearance.headgear_style, "headgear_crest": appearance.headgear_crest,
		"beard": appearance.beard_style, "left_pauldron": appearance.left_pauldron_style, "right_pauldron": appearance.right_pauldron_style,
		"belt_trinket": appearance.belt_trinket_id, "back_buckler_targe": appearance.back_buckler_targe, "split_hewing_apron": appearance.split_hewing_apron,
		"coat": coat, "dye": appearance.coat_dye_preset, "trim": trim, "tunic": appearance.value_2_tunic_color, "rim": appearance.role_rim_color,
		"body_build": appearance.body_build,
	}
	# The Seal-and-Tuck Grimoire dresses the fresh rig: its youth silhouette, its tier and its seals.
	if actor.seal != null:
		actor.seal.apply_visuals()


## Whether this hero is drawn as the Level 1 youth: a player (not an AI
## companion) still Unsworn, on the trail before Level 10.
## Which youth this seat is (docs/26 §7): Player 1 the tale's own choice (PartyProgress.hero_style),
## the seats after alternate from it, so siblings on the couch read apart.
func youth_style_for_seat() -> StringName:
	var chosen: StringName = PartyProgress.current.hero_style if PartyProgress.current != null else HeroAppearanceResource.YOUTH_BOY
	if actor == null or actor.party_slot % 2 == 0:
		return chosen
	return HeroAppearanceResource.YOUTH_BOY if chosen == HeroAppearanceResource.YOUTH_GIRL else HeroAppearanceResource.YOUTH_GIRL


func is_youth_seat() -> bool:
	if not youth_heroes or actor == null or actor.loadout == null:
		return false
	if PartyProgress.current != null and PartyProgress.current.endgame_kits_for_testing:
		return false
	if not LevelBase.solo_youth_boot and (actor.is_companion or actor.loadout.calling != Callings.UNSWORN):
		return false
	return ClassLoadouts.PLAYER_CLASSES.has(actor.loadout.class_id)


## Whether this hero is the Level 1 youth.
func is_youth() -> bool:
	return appearance != null and appearance.is_youth() and has_rig()


## Hangs the youth's satchel (already on the hip socket) behind the hip and outboard
## of the thigh, so a swinging leg never passes through it, on a leather hanger from
## the belt (docs/26 §3). The title's knoll uses it too.
static func hang_youth_satchel(satchel: Node3D, rig: Skeleton3D, girl: bool, material: Material) -> void:
	satchel.position = YOUTH_GIRL_SATCHEL_AT if girl else YOUTH_SATCHEL_AT
	satchel.scale = Vector3.ONE * YOUTH_SATCHEL_SCALE
	var hip: BoneAttachment3D = satchel.get_parent() as BoneAttachment3D
	var bone: int = rig.find_bone(hip.bone_name) if hip != null else -1
	if bone < 0:
		return
	satchel.add_child(HeroYouthAtelier.build_satchel_hanger(material, rig.get_bone_global_rest(bone) * satchel.transform))


## The Fellowship's kit on the sockets: the satchel, an off-hand piece, what's on the back.
func _build_kit(row: int, loadout: ClassLoadoutResource) -> void:
	var satchel: Node3D = HeroMeshAtelier.build_scribe_satchel(body_material)
	satchel.position = Vector3(-0.215, -0.1, 0.07)
	socket(HeroRigBuilder.HIP_SATCHEL_SOCKET).add_child(satchel)
	if appearance.is_youth():
		hang_youth_satchel(satchel, skeleton, appearance.youth_style == HeroAppearanceResource.YOUTH_GIRL, body_material)
		if appearance.youth_style != HeroAppearanceResource.YOUTH_GIRL and HeroYouthAtelier.has_boy_sculpt():
			satchel.visible = false
			var sword_mesh: ArrayMesh = HeroYouthAtelier.load_boy_hip_sword()
			if sword_mesh != null:
				_hip_sword = MeshInstance3D.new()
				_hip_sword.name = "HipSword"
				_hip_sword.mesh = sword_mesh
				_hip_sword.skin = HeroRigBuilder.skin_of(skeleton)
				_hip_sword.material_override = body_material
				skeleton.add_child(_hip_sword)
				_hip_sword.skeleton = _hip_sword.get_path_to(skeleton)
	_satchel_flap = satchel.get_node(^"Flap") as Node3D
	var weapon_type: int = loadout.weapon.weapon_type if loadout.weapon != null else EquipmentItemResource.WeaponType.LIGHT_SWORD
	var free_off_hand: bool = weapon_type == EquipmentItemResource.WeaponType.LIGHT_SWORD
	var back: Node3D = socket(HeroRigBuilder.BACK_STOW_SOCKET)
	var quivered: bool = loadout.is_ranged() and weapon_type == EquipmentItemResource.WeaponType.BOW
	match row:
		0:
			# The banded oak-and-brass Greatshield on the off forearm, or on the back for a two-hander.
			var shield: Node3D = HeroMeshAtelier.build_greatshield(body_material)
			if free_off_hand:
				# Strapped across the forearm, its long side across the arm, and a little out from it,
				# so it clears the shoulder, the head and the chest in every pose (13_PLAYTEST §2.7).
				shield.transform = SHIELD_ON_FOREARM
				socket(HeroRigBuilder.OFF_HAND_SOCKET).add_child(shield)
				if appearance.is_youth():
					_combat_kit.append(shield)
			else:
				shield.transform = Transform3D(Basis(Vector3.UP, -PI * 0.5), Vector3(0.0, -0.06, BACK_GEAR_DEPTH + 0.04))
				back.add_child(shield)
				_back_gear = not appearance.is_youth()
				if appearance.is_youth():
					_combat_kit.append(shield)
			_shield = shield
		2:
			# The brass Tether-Lantern hanging at the left hip, really glowing.
			_lantern = HeroMeshAtelier.build_tether_lantern(body_material, LANTERN_GLOW)
			_lantern.position = Vector3(-0.235, -0.04, -0.1)
			socket(HeroRigBuilder.HIP_SATCHEL_SOCKET).add_child(_lantern)
	if quivered:
		var quiver: Node3D = HeroMeshAtelier.build_quiver(body_material)
		quiver.transform = Transform3D(Basis(Vector3.BACK, -0.35), Vector3(0.12, 0.02, BACK_GEAR_DEPTH - 0.04
			+ (YOUTH_QUIVER_EXTRA_DEPTH if appearance.is_youth() else 0.0)))
		back.add_child(quiver)
		_back_gear = not appearance.is_youth()
		if appearance.is_youth():
			_combat_kit.append(quiver)
	if appearance.back_buckler_targe and row != 0:
		var targe: Node3D = HeroMeshAtelier.build_buckler_targe(body_material)
		targe.position = Vector3(-0.05 if quivered else 0.0, -0.02, BACK_GEAR_DEPTH - 0.03)
		back.add_child(targe)
		_back_gear = true


## One of the skeleton's four sockets by name (HeroRigBuilder.MAIN_HAND_SOCKET...).
func socket(socket_name: StringName) -> BoneAttachment3D:
	return HeroRigBuilder.socket(skeleton, socket_name) if is_instance_valid(skeleton) else null


## Builds the weapon this hero holds, sculpted at its tier, and mounts it in
## hand (the bow in the off hand). Returns it, or null without a rig.
func mount_weapon(item: EquipmentItemResource) -> Node3D:
	if not has_rig() or item == null:
		return null
	var weapon: Node3D = HeroMeshAtelier.build_tiered_weapon(item.weapon_type, int(item.equipment_tier), item.item_id)
	_weapon_mount = Node3D.new()
	_weapon_mount.name = "WeaponMount"
	_weapon_mount.add_child(weapon)
	_hold(item)
	set_weapon(weapon, item)
	return weapon


func _hold(item: EquipmentItemResource) -> void:
	var bow: bool = item.weapon_type == EquipmentItemResource.WeaponType.BOW
	var hand: BoneAttachment3D = socket(HeroRigBuilder.OFF_HAND_SOCKET if bow else HeroRigBuilder.MAIN_HAND_SOCKET)
	if _weapon_mount.get_parent() != null:
		_weapon_mount.get_parent().remove_child(_weapon_mount)
	hand.add_child(_weapon_mount)
	_weapon_mount.transform = HeroMeshAtelier.GRIP_MOUNT
	# A youth's hand is already 1.28x; the weapon itself reads at 1.25x.
	_weapon_mount.scale = Vector3.ONE * _youth_weapon_scale() / _youth_hand_scale()
	_stowed = false
	if is_instance_valid(_hip_sword):
		_hip_sword.visible = false


## Out of a fight a while, the weapon goes on the back; any action draws it
## again. The youth tucks it away altogether (empty hands on the orchard
## lanes) and draws it into hand when a fight starts.
func _stow(stowed: bool) -> void:
	if stowed == _stowed or not is_instance_valid(_weapon_mount) or _weapon_item == null:
		return
	if is_youth():
		_tuck_away(stowed)
		return
	if not stowed:
		_hold(_weapon_item)
		return
	_weapon_mount.get_parent().remove_child(_weapon_mount)
	socket(HeroRigBuilder.BACK_STOW_SOCKET).add_child(_weapon_mount)
	var half: float = HeroMeshAtelier.weapon_length(_weapon_item.weapon_type) * 0.5
	_weapon_mount.transform = Transform3D(STOW_BASIS, -STOW_BASIS.y * half * _youth_weapon_scale() + Vector3(0.0, 0.04, BACK_GEAR_DEPTH))
	_weapon_mount.scale = Vector3.ONE * _youth_weapon_scale()
	_stowed = true


## The youth's empty hands: hide the tool and its fight kit, or draw them with a pop and a reach.
func _tuck_away(hidden: bool) -> void:
	_stowed = hidden
	_weapon_mount.visible = not hidden
	for piece: Node3D in _combat_kit:
		if is_instance_valid(piece):
			piece.visible = not hidden
	if is_instance_valid(_hip_sword):
		_hip_sword.visible = hidden
	if hidden:
		_draw_pop = 0.0
		_weapon_mount.scale = Vector3.ONE
		return
	_draw_pop = 1.0
	var bow: bool = _weapon_item.weapon_type == EquipmentItemResource.WeaponType.BOW
	animator.play_overlay(HeroCombatAnimator.YOUTH_DRAW_LEFT if bow else HeroCombatAnimator.YOUTH_DRAW_RIGHT)


## Whether the youth's hands are empty right now (the tool tucked away).
func is_empty_handed() -> bool:
	return is_youth() and (not is_instance_valid(_weapon_mount) or not _weapon_mount.visible)


## Whether the weapon is on the back right now.
func is_weapon_stowed() -> bool:
	return _stowed


## The weapon this hero holds (built here or by ActorBase from its item), so R and L+R can swell it.
func set_weapon(weapon_root: Node3D, item: EquipmentItemResource) -> void:
	_weapon = weapon_root
	_weapon_item = item
	# A sculpted weapon's grip is its origin; a part-built prop swells about its trail base (or the bow's grip).
	_weapon_pivot = Vector3.ZERO if has_rig() else item.trail_base
	_weapon_materials.clear()
	_channel_left = 0.0
	_sign_stone = weapon_root.find_child("SignStoneCore", true, false) as MeshInstance3D
	for mesh: Node in weapon_root.find_children("*", "MeshInstance3D", true, false):
		var shape: MeshInstance3D = mesh as MeshInstance3D
		var material: Material = shape.material_override
		if material == null and shape.mesh is PrimitiveMesh:
			material = (shape.mesh as PrimitiveMesh).material
		if material is ShaderMaterial:
			_weapon_materials.append(material)
	_attach_weapon_seal_pass()


## How big the weapon is drawn right now (2.0 at the height of an R channel).
func weapon_scale() -> float:
	return _weapon.scale.x if is_instance_valid(_weapon) else 1.0


## The world positions of the weapon's trail base and tip (empty without them).
func trail_points() -> PackedVector3Array:
	if not is_instance_valid(_weapon):
		return PackedVector3Array()
	var base: Node3D = _weapon.get_node_or_null(^"TrailBase") as Node3D
	var tip: Node3D = _weapon.get_node_or_null(^"TrailTip") as Node3D
	if base == null or tip == null:
		return PackedVector3Array()
	return PackedVector3Array([base.global_position, tip.global_position])


## The weapon root (for tests and the trail).
func weapon() -> Node3D:
	return _weapon if is_instance_valid(_weapon) else null


# --- Each tick ------------------------------------------------------------------

## Poses the hero for this tick: the animator's frame-locked clip, then the
## modifier's springs, IK and hit-stop, then the kit and the shader's play
## state. `moved` is the hero's velocity (worked out from its motion, so
## networked copies move too); `frozen` holds the clips still through a hit-stop.
func update_rig(delta: float, moved: Vector3, frozen: bool = false) -> void:
	_age += delta
	if _lantern != null:
		_lantern.rotation.z = sin(_age * 2.4) * LANTERN_SWAY * 0.4
		_lantern.rotation.x = sin(_age * 1.7) * LANTERN_SWAY * 0.3
	if not has_rig():
		return
	# Alive (docs/26 §8): the eyes blink on their own rhythm.
	body_material.set_shader_parameter(&"eye_blink", HeroMeshAtelier.blink_amount(_age, float(actor.party_slot) + 0.37))
	_hit_stop_left = maxf(0.0, _hit_stop_left - delta)
	if frozen and _hit_stop_left <= 0.0:
		_hit_stop_left = delta
	animator.vertical_speed = moved.y
	animator.update(delta, frozen)
	_stow(animator.calm)
	if _draw_pop > 0.0 and is_instance_valid(_weapon_mount):
		_draw_pop = maxf(0.0, _draw_pop - delta / DRAW_POP_TIME)
		# Grows into the hand with a little overshoot.
		var grow: float = 1.0 - _draw_pop
		_weapon_mount.scale = Vector3.ONE * clampf(0.25 + 0.75 * grow + 0.12 * sin(grow * PI), 0.01, 1.2)
	_feed_kinematics(delta, moved, frozen)
	skeleton.advance(delta)
	_update_kit(delta)
	_update_shader_state(delta)


func _feed_kinematics(delta: float, moved: Vector3, frozen: bool) -> void:
	var k: StorybookKinematicsModifier3D = kinematics
	k.velocity = Vector3.ZERO if frozen else moved
	k.move_speed = actor.loadout.stats.move_speed
	# Sprinting (K1) leans the hero further into the run, worked out from speed so a networked copy leans too.
	var flat_speed: float = Vector2(moved.x, moved.z).length()
	k.lean_reach = SPRINT_LEAN_REACH if not frozen and flat_speed > actor.loadout.stats.move_speed * SPRINT_LEAN_FROM else 1.0
	k.stamina_ratio = actor.stats.stamina / maxf(actor.stats.stats.max_stamina, 1.0) if actor.stats != null else 1.0
	k.winded = actor.is_multiplayer_authority() and actor.action_queue != null and actor.action_queue.winded
	k.hit_stop_left = _hit_stop_left if frozen else 0.0
	k.hit_stop_duration = _hit_stop_total
	k.foot_ik_weight = animator.foot_ik_weight
	var whole_body: bool = animator.clip == &"dodge_roll_evade" or animator.clip == &"hearth_rite_tuck" or animator.clip == &"downed_slump"
	k.lean_weight = 0.0 if whole_body else 1.0
	k.grip_weight = animator.grip_weight
	# Gear strapped on the back holds the cloak's top under it (13_PLAYTEST §2.8).
	k.back_strapped = _stowed or _back_gear
	k.draw_weight = animator.draw_weight
	if WorldAtmosphereDirector.current != null:
		k.wind = WorldAtmosphereDirector.current.wind
	# The off hand's grip on a two-hander slides down the haft as the blow lands.
	var grip: Node3D = _weapon.get_node_or_null(^"HaftGripMarker") as Node3D if is_instance_valid(_weapon) else null
	if grip != null and _weapon_item != null:
		var landing: bool = actor.current_phase() == ActionQueueComponent.Phase.ACTIVE
		_grip_slide = move_toward(_grip_slide, 1.0 if landing else 0.0, delta * 8.0)
		grip.position.y = lerpf(GRIP_HIGH.get(_weapon_item.weapon_type, 0.5), GRIP_LOW.get(_weapon_item.weapon_type, 0.3), _grip_slide)
		k.grip_in_hand = _weapon_mount.transform * _weapon.transform * grip.transform
	else:
		k.grip_weight = 0.0
	_probe_ground(k)
	k.has_look_target = false
	if actor.current_action() == null and not frozen:
		var target: Vector3 = _look_target()
		if target != Vector3.INF:
			k.has_look_target = true
			k.look_target = target


## Raycasts under each foot for the ground's height there, relative to the hero's feet.
func _probe_ground(k: StorybookKinematicsModifier3D) -> void:
	k.ground_left = 0.0
	k.ground_right = 0.0
	k.grounded = actor.is_on_floor() or not actor.is_multiplayer_authority()
	if not k.grounded or not actor.is_inside_tree():
		return
	var space: PhysicsDirectSpaceState3D = actor.get_world_3d().direct_space_state
	var origin_y: float = actor.global_position.y
	var heights: Array[float] = []
	for bone: int in [HeroRigBuilder.Bone.FOOT_L, HeroRigBuilder.Bone.FOOT_R]:
		var foot: Vector3 = skeleton.global_transform * skeleton.get_bone_global_pose(bone).origin
		var query: PhysicsRayQueryParameters3D = PhysicsRayQueryParameters3D.create(
			Vector3(foot.x, origin_y + GROUND_PROBE_UP, foot.z), Vector3(foot.x, origin_y - GROUND_PROBE_DOWN, foot.z),
			ActorBase.LAYER_WORLD | ActorBase.LAYER_LOW_SCENERY)
		var hit: Dictionary = space.intersect_ray(query)
		heights.append(clampf((hit["position"] as Vector3).y - origin_y, -GROUND_MAX_STEP, GROUND_MAX_STEP) if not hit.is_empty() else 0.0)
	# The modifier works in the skeleton's space (the youth's is drawn at 0.9).
	var scale_y: float = maxf(skeleton.scale.y, 0.01)
	k.ground_left = heights[0] / scale_y
	k.ground_right = heights[1] / scale_y


## A curious hob to parley with or an open Glimmer-Spot within 8 m (Vector3.INF for none).
func _look_target() -> Vector3:
	var best: Vector3 = Vector3.INF
	var nearest: float = StorybookKinematicsModifier3D.LOOK_RANGE
	for foe: ActorBase in CombatDirector.current.enemies():
		var curious: bool = foe.spectrum != null and foe.spectrum.is_parleyable()
		var glimmering: bool = foe.glimmer != null and foe.glimmer.is_open()
		if not curious and not glimmering:
			continue
		var distance: float = foe.global_position.distance_to(actor.global_position)
		if distance < nearest:
			nearest = distance
			best = foe.global_position + Vector3.UP * foe.body_height() * 0.75
	return best


## The kit's motion: the bowstring follows the draw hand, the Sign-stone floats
## and turns, the satchel's flap opens for a card.
func _update_kit(delta: float) -> void:
	if is_instance_valid(_weapon) and _weapon_item != null and _weapon_item.weapon_type == EquipmentItemResource.WeaponType.BOW:
		var mid: Node3D = _weapon.get_node_or_null(^"BowString/BowStringMid") as Node3D
		if mid != null:
			var rest: Vector3 = Vector3(0.0, 0.0, 0.12)
			var hand: Vector3 = _weapon.get_node(^"BowString").to_local(socket(HeroRigBuilder.MAIN_HAND_SOCKET).global_position)
			mid.position = rest.lerp(hand, animator.draw_weight)
			HeroMeshAtelier.update_bowstring(_weapon)
	if is_instance_valid(_sign_stone):
		var spot: Vector3 = _sign_stone.get_meta(&"rest_position", _sign_stone.position)
		_sign_stone.position = spot + Vector3(0.0, sin(_age * 2.6) * STONE_BOB, 0.0)
		_sign_stone.rotate_y(STONE_SPIN * delta)
	if _satchel_flap != null:
		var opening: bool = animator.clip.begins_with("card_invoke") or animator.clip == &"hearth_rite_tuck" or animator.overlay_clip() != &""
		_satchel_flap.rotation.z = move_toward(_satchel_flap.rotation.z, -1.1 if opening else 0.0, delta * 8.0)


## The shader's play state: the Sign veins, the solo Dread-Chill frost and The Lantern's Promise warmth.
func _update_shader_state(delta: float) -> void:
	var vein_color: Color = _coat_ink
	var vein: float = 0.0
	match sign_coat_look():
		SignFlowComponent.CoatLook.TRAIL_TUCK:
			vein_color = _coat_ambient
			vein = TUCK_VEIN_GLOW
		SignFlowComponent.CoatLook.COAT:
			vein = COAT_VEIN_GLOW
	if _flare_left > 0.0:
		vein_color = _flare_ink
		vein = FLARE_VEIN_GLOW
	if _channel_lit > vein / FLARE_VEIN_GLOW:
		vein_color = _channel_color
		vein = _channel_lit * FLARE_VEIN_GLOW
	var frost: bool = false
	var warm: bool = false
	var flow: SignFlowComponent = actor.sign_flow
	if flow != null and SignFlowComponent.enabled and flow.is_flow_window_open():
		var frames: int = flow.flow_window_frames()
		frost = frames == SignFlowComponent.DREAD_CHILL_WINDOW_FRAMES
		warm = frames == SignFlowComponent.LANTERNS_PROMISE_WINDOW_FRAMES
	_frost = move_toward(_frost, 1.0 if frost else 0.0, delta * 6.0)
	_warmth = move_toward(_warmth, 1.0 if warm else 0.0, delta * 6.0)
	body_material.set_shader_parameter(&"active_sign_color", vein_color)
	body_material.set_shader_parameter(&"sign_emission_strength", vein)
	body_material.set_shader_parameter(&"dread_chill_frost", _frost)
	body_material.set_shader_parameter(&"lantern_promise_warmth", _warmth)
	if is_instance_valid(_sign_stone):
		var primitive: PrimitiveMesh = _sign_stone.mesh as PrimitiveMesh
		var stone: StandardMaterial3D = primitive.material as StandardMaterial3D if primitive != null else null
		if stone != null:
			var tint: Color = vein_color if vein > 0.0 else ArsenalCatalog.SIGN_STONE_COLOR
			stone.albedo_color = tint
			stone.emission = tint


## The shader's state, for checks: the frost, the warmth and the vein glow.
func shader_state() -> Dictionary:
	if body_material == null:
		return {}
	return {"frost": float(body_material.get_shader_parameter(&"dread_chill_frost")), "warmth": float(body_material.get_shader_parameter(&"lantern_promise_warmth")),
		"sign": float(body_material.get_shader_parameter(&"sign_emission_strength"))}


## A hit-stop just froze this hero for `duration` seconds (the tremor and squash play through it).
func note_hit_stop(duration: float) -> void:
	if _hit_stop_left <= 0.0:
		_hit_stop_total = 0.0
	_hit_stop_left = maxf(_hit_stop_left, duration)
	_hit_stop_total = maxf(_hit_stop_total, duration)


# --- One-shots ------------------------------------------------------------------

## The Truce-Sign bow when a curious hob this hero greeted starts to dance.
func play_truce_sign_parley() -> void:
	if has_rig():
		animator.play_one_shot(&"truce_sign_parley")


## The lunging counter when this hero lands a Bravery Counter on a Glimmer-Spot.
func play_bravery_counter() -> void:
	if has_rig():
		animator.play_one_shot(&"bravery_counter_strike")


## The deflecting bash of a Perfect Guard.
func play_perfect_guard_parry() -> void:
	if has_rig():
		animator.play_one_shot(&"perfect_guard_parry")


# --- Martial Imbuement and Sign-Flow ---------------------------------------------

## Starts the swell when an R or L+R begins, and plays it out (every peer calls
## this each frame with the action the hero is doing).
func update_channel(delta: float, action: CombatActionResource) -> void:
	_update_seal_flare(delta)
	var action_id: StringName = action.action_id if action != null else &""
	if action_id != _channel_action:
		_channel_action = action_id
		if action != null and action.is_skill():
			_channel_left = CHANNEL_TIME
			_channel_peak = ULT_CHANNEL_SCALE if action.command == CombatActionResource.Command.TRIGGER_BOTH_ULT else CHANNEL_SCALE
			_channel_color = UNINKED_CHANNEL_COLOR if action.scribe_sign == ScribeSignResource.Sign.NONE \
				else ArsenalCatalog.current.sign_seal(action.scribe_sign).color
		elif action != null and actor != null and actor.combo != null and actor.combo.finisher != null and actor.combo.finisher_action == action:
			_channel_left = CHANNEL_TIME
			_channel_peak = COMBO_FINISHER_SCALE
			_channel_color = Color(1.0, 0.92, 0.45)
			flash_flow_ring()
		elif action != null and action.command == CombatActionResource.Command.HEAVY:
			_channel_left = minf(CHANNEL_TIME, action.windup_time + action.active_time)
			_channel_peak = HEAVY_SWING_SCALE
			_channel_color = Color(1.0, 0.84, 0.38)
		elif action == null and _channel_peak < CHANNEL_SCALE:
			_channel_left = 0.0
	if not is_instance_valid(_weapon):
		return
	var swell: float = 0.0
	if _channel_left > 0.0:
		_channel_left = maxf(0.0, _channel_left - delta)
		var t: float = 1.0 - _channel_left / CHANNEL_TIME
		swell = smoothstep(0.0, CHANNEL_RISE, t) * (1.0 - smoothstep(CHANNEL_FALL, 1.0, t))
	_channel_lit = swell
	var size: float = lerpf(1.0, _channel_peak, swell)
	var tint: Color = _channel_color
	var lit: float = swell
	# Sign-Flow: the Hearth-Rite's steady 1.35x in its Place-Card's tint, a cast's 2.0x flare, a coat's soft rim.
	var coat_size: float = 1.0
	var coat_tint: Color = _coat_ink
	var coat_lit: float = 0.0
	if _coat_look == SignFlowComponent.CoatLook.TRAIL_TUCK:
		coat_size = TRAIL_TUCK_SCALE
		coat_tint = _coat_ambient
		coat_lit = TRAIL_TUCK_GLOW
	elif _coat_left > 0.0:
		_coat_left = maxf(0.0, _coat_left - delta)
		coat_lit = COAT_GLOW
	if _flare_left > 0.0:
		_flare_left = maxf(0.0, _flare_left - delta)
		var t: float = 1.0 - _flare_left / SIGN_FLOW_FLARE_TIME
		var flare: float = smoothstep(0.0, FLARE_RISE, t) * (1.0 - smoothstep(FLARE_FALL, 1.0, t))
		coat_size = maxf(coat_size, lerpf(1.0, SIGN_FLOW_FLARE_SCALE, flare))
		if flare > coat_lit:
			coat_tint = _flare_ink
			coat_lit = flare
	size = maxf(size, coat_size)
	if coat_lit > lit:
		tint = coat_tint
		lit = coat_lit
	_weapon.scale = Vector3.ONE * size
	# Swell about the grip, wherever the swing has turned the weapon.
	_weapon.position = Basis.from_euler(_weapon.rotation) * (_weapon_pivot * (1.0 - size))
	var glow: Color = tint * CHANNEL_GLOW * lit
	for material: Material in _weapon_materials:
		StorybookMaterial.set_glow(material, glow)
		var cel: ShaderMaterial = material as ShaderMaterial
		if cel != null:
			cel.set_shader_parameter(&"rim_color", tint if lit > 0.0 else StorybookMaterial.WARM_RIM)
			cel.set_shader_parameter(&"rim_strength", lerpf(PropBuilder.PROP_RIM, 2.5, lit))
	_update_manifestation(delta)
	_update_choreography(delta)


## Sign-Flow's look on this hero, on every peer (CombatDirector.show_sign_coat):
## SignFlowComponent.CoatLook TRAIL_TUCK (until cleared), FLARE or COAT (for
## `seconds`), or CLEAR. `ink` is the leaf's Sign colour, `ambient` its Place-Card's tint.
func show_sign_coat(look: int, ink: Color, ambient: Color, mode: int, seconds: float) -> void:
	match look:
		SignFlowComponent.CoatLook.FLARE:
			_flare_left = maxf(seconds, 0.0)
			_flare_ink = ink
			play_pocket_draw_ignition(ink)
			return
		SignFlowComponent.CoatLook.BLESSING:
			play_overhead_blessing_choreography(ambient)
			return
		SignFlowComponent.CoatLook.COAT:
			_coat_left = maxf(seconds, 0.0)
		SignFlowComponent.CoatLook.CLEAR:
			_coat_left = 0.0
	_coat_look = look
	_coat_ink = ink
	_coat_ambient = ambient
	_coat_mode = mode


## The Sign-Flow look on now (SignFlowComponent.CoatLook): a tuck, a live coat, or CLEAR.
func sign_coat_look() -> int:
	if _coat_look == SignFlowComponent.CoatLook.COAT and _coat_left <= 0.0:
		return SignFlowComponent.CoatLook.CLEAR
	return _coat_look


## A Ward-Mantle's shoulder crest and a Lantern-Tether's motes, while a tuck or coat is on.
func _update_manifestation(delta: float) -> void:
	var on: int = sign_coat_look()
	var showing: bool = on == SignFlowComponent.CoatLook.TRAIL_TUCK or on == SignFlowComponent.CoatLook.COAT
	var color: Color = _coat_ambient if on == SignFlowComponent.CoatLook.TRAIL_TUCK else _coat_ink
	var mantle: bool = showing and _coat_mode == ScribeCardResource.ManifestationMode.WARD_MANTLE
	var tether: bool = showing and _coat_mode == ScribeCardResource.ManifestationMode.LANTERN_TETHER
	if mantle and not is_instance_valid(_mantle):
		_mantle = Node3D.new()
		_mantle.name = "WardMantle"
		_mantle.add_child(ShapeKit.no_shadow(ShapeKit.torus("Crest", MANTLE_RADIUS - 0.07, MANTLE_RADIUS, Vector3(0.0, MANTLE_HEIGHT, 0.0),
			StorybookMaterial.glowing(color, 2.5))))
		add_child(_mantle)
	if tether and not is_instance_valid(_motes):
		_motes = Node3D.new()
		_motes.name = "LanternMotes"
		_motes.position = Vector3(0.0, MOTE_HEIGHT, 0.0)
		for index: int in 3:
			var angle: float = TAU * index / 3.0
			_motes.add_child(ShapeKit.no_shadow(ShapeKit.sphere("Mote%d" % index, MOTE_SIZE, Vector3(cos(angle), 0.0, sin(angle)) * MOTE_RADIUS,
				StorybookMaterial.glowing(color, 3.0))))
		add_child(_motes)
	if is_instance_valid(_mantle):
		_mantle.visible = mantle
		if mantle:
			_tint_children(_mantle, color)
	if is_instance_valid(_motes):
		_motes.visible = tether
		if tether:
			_motes.rotate_y(MOTE_SPIN * delta)
			_tint_children(_motes, color)
	_guard_block_flash = maxf(0.0, _guard_block_flash - delta)
	var guarding: bool = actor != null and actor.stats != null and actor.stats.guarding and not actor.stats.is_downed
	if guarding and not is_instance_valid(_guard_arc):
		_guard_arc = _build_stylized_guard_arc()
		add_child(_guard_arc)
	if is_instance_valid(_guard_arc):
		_guard_arc.visible = guarding
		if guarding and _guard_arc_material != null:
			var in_perfect: bool = actor.stats.stats.can_perfect_guard \
				and CombatDirector.game_time() - actor.stats.guard_started_at <= actor.stats.stats.perfect_guard_window
			var arc_color: Color = Color(1.0, 0.92, 0.45) if in_perfect else (color if mantle else Color(0.62, 0.84, 1.0))
			var arc_alpha: float = 0.65 if in_perfect else (0.48 if mantle else 0.38)
			if _guard_block_flash > 0.0:
				arc_alpha = 0.82
				_guard_arc.scale = Vector3(1.18, 1.18, 1.4)
			elif in_perfect:
				_guard_arc.scale = Vector3(1.1, 1.1, 1.2)
			else:
				_guard_arc.scale = Vector3.ONE
			_guard_arc_material.albedo_color = Color(arc_color, arc_alpha)
			_guard_arc_material.emission = arc_color
			var emblem: MeshInstance3D = _guard_arc.get_node_or_null(^"WardEmblem") as MeshInstance3D
			var emblem_mat: ShaderMaterial = (emblem.mesh as QuadMesh).material as ShaderMaterial if emblem != null and emblem.mesh is QuadMesh else null
			if emblem_mat != null:
				emblem_mat.set_shader_parameter(&"tint", arc_color.lightened(0.2))
				var active_sign: int = actor.sign_flow.coat_sign if actor.sign_flow != null and mantle else ScribeSignResource.Sign.NONE
				var glyph: int = ArsenalCatalog.current.sign_seal(active_sign).glyph if active_sign != ScribeSignResource.Sign.NONE and ArsenalCatalog.current != null else 0
				emblem_mat.set_shader_parameter(&"glyph", glyph)


func _build_stylized_guard_arc() -> MeshInstance3D:
	_guard_arc_material = StorybookMaterial.glowing(Color(0.62, 0.84, 1.0), 2.4)
	_guard_arc_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_guard_arc_material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_guard_arc_material.cull_mode = BaseMaterial3D.CULL_DISABLED
	var ward: MeshInstance3D = ShapeKit.no_shadow(ShapeKit.box("GuardArc", Vector3(0.95, 1.05, 0.045), Vector3(0.0, 1.05, -0.52), _guard_arc_material))
	var gilt_mat: StandardMaterial3D = StorybookMaterial.glowing(GILT_TRIM_COLOR, 2.2)
	gilt_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	# Heraldic gilt-brass frame rails & top/bottom chevron points.
	for side: float in [-1.0, 1.0]:
		ward.add_child(ShapeKit.no_shadow(ShapeKit.box("SideRim", Vector3(0.06, 0.92, 0.07), Vector3(side * 0.475, 0.0, 0.0), gilt_mat)))
		var top_chev: MeshInstance3D = ShapeKit.no_shadow(ShapeKit.box("TopRim", Vector3(0.52, 0.06, 0.07), Vector3(side * 0.23, 0.51, 0.0), gilt_mat))
		top_chev.rotation.z = -side * 0.18
		ward.add_child(top_chev)
		var bot_chev: MeshInstance3D = ShapeKit.no_shadow(ShapeKit.box("BottomRim", Vector3(0.54, 0.06, 0.07), Vector3(side * 0.23, -0.51, 0.0), gilt_mat))
		bot_chev.rotation.z = side * 0.24
		ward.add_child(bot_chev)
	# Central luminous Sign Seal Emblem plane on the front of the ward.
	var emblem_mat: ShaderMaterial = ShaderMaterial.new()
	emblem_mat.shader = GLYPH_SEAL_SHADER
	emblem_mat.set_shader_parameter(&"hold", 1.0)
	emblem_mat.set_shader_parameter(&"intensity", 2.6)
	var quad: QuadMesh = QuadMesh.new()
	quad.size = Vector2(0.68, 0.68)
	quad.material = emblem_mat
	var emblem: MeshInstance3D = MeshInstance3D.new()
	emblem.name = "WardEmblem"
	emblem.mesh = quad
	emblem.position = Vector3(0.0, 0.0, -0.035)
	emblem.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ward.add_child(emblem)
	return ward


## Whether the 3D Guard Shield Arc is currently visible in front of the hero.
func is_guard_arc_visible() -> bool:
	return is_instance_valid(_guard_arc) and _guard_arc.visible


## Ripples the 3D Guard Shield Arc when a blocked hit lands.
func flash_guard_block() -> void:
	_guard_block_flash = 0.25


## Spawns a brief sky-blue afterimage silhouette at the hero's position when a dodge i-frame evades a strike.
func spawn_dodge_ghost() -> void:
	var holder: Node = CombatDirector.current.effects_root if CombatDirector.current != null and CombatDirector.current.effects_root != null else (actor.get_parent() if actor != null else null)
	if holder == null or not holder.is_inside_tree() or actor == null:
		return
	var mat: StandardMaterial3D = StorybookMaterial.glowing(Color(0.62, 0.95, 1.0), 2.8)
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.albedo_color = Color(0.62, 0.95, 1.0, 0.55)
	var ghost: MeshInstance3D = ShapeKit.no_shadow(ShapeKit.capsule("DodgeGhost", actor.body_radius() * 0.95, actor.body_height() * 0.9,
		actor.global_position + Vector3(0.0, actor.body_height() * 0.45, 0.0), mat))
	holder.add_child(ghost)
	var tween: Tween = ghost.create_tween()
	tween.set_parallel(true)
	tween.tween_property(ghost, "scale", Vector3(1.22, 1.05, 1.22), 0.35)
	tween.tween_property(mat, "albedo_color:a", 0.0, 0.35)
	tween.chain().tween_callback(ghost.queue_free)


# --- The card choreography (14 GDD §8) ----------------------------------------

## The Hearth-Rite's Overhead Pocket Blessing, in the Place-Card's tint.
func play_overhead_blessing_choreography(sign_color: Color) -> void:
	_start_choreography(Choreography.OVERHEAD_BLESSING, sign_color)


## A Sign-Flow cast's Offhand Pocket-Draw and blade ignition, in the leaf's Sign colour.
func play_pocket_draw_ignition(sign_color: Color) -> void:
	_start_choreography(Choreography.POCKET_DRAW, sign_color)


## The choreography playing now (Choreography.NONE when none is).
func choreography() -> Choreography:
	return _choreo


## How many times a choreography has played on this hero.
func choreography_count(kind: Choreography) -> int:
	return _played.get(kind, 0)


## How high the card's top edge rose in the last choreography, in metres above the hero's feet.
func card_peak_height() -> float:
	return _card_peak


## Whether the Overhead Pocket Blessing's ink column is pouring right now.
func is_ink_pouring() -> bool:
	return is_instance_valid(_ink_column) and _ink_column.visible


## Whether the weapon is drawn (the Overhead Pocket Blessing puts it away for a moment).
func is_weapon_drawn() -> bool:
	return not is_instance_valid(_weapon) or _weapon.visible


## Whether the vellum card is out of the pocket right now.
func is_card_out() -> bool:
	return is_instance_valid(_card) and _card.visible


func _start_choreography(kind: Choreography, color: Color) -> void:
	if not has_rig():
		return # A dropped-in model has no hands to play it with.
	_end_choreography()
	_choreo = kind
	_choreo_time = 0.0
	_choreo_color = color
	_card_peak = 0.0
	_played[kind] = _played.get(kind, 0) + 1
	var hand: BoneAttachment3D = socket(HeroRigBuilder.MAIN_HAND_SOCKET if kind == Choreography.OVERHEAD_BLESSING else HeroRigBuilder.OFF_HAND_SOCKET)
	match kind:
		Choreography.OVERHEAD_BLESSING:
			animator.play_overlay(&"overhead_pocket_blessing")
		Choreography.POCKET_PULL:
			animator.play_overlay(&"pocket_pull_flourish")
		_:
			animator.play_overlay(&"offhand_pocket_draw")
	if _card_material == null:
		_card_material = StorybookMaterial.glowing(VELLUM_COLOR, CARD_GLOW)
		_card_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_card_material.albedo_color = VELLUM_COLOR
	_card_material.emission = VELLUM_COLOR.lerp(color, 0.25)
	_card = ShapeKit.no_shadow(ShapeKit.box("VellumCard", CARD_SIZE, Vector3(0.0, CARD_IN_HAND, 0.0), _card_material))
	_decorate_card_plane(_card, CARD_SIZE, color, 0)
	_card.visible = false
	hand.add_child(_card)
	if kind == Choreography.OVERHEAD_BLESSING:
		if _ink_material == null:
			_ink_material = StorybookMaterial.glowing(color, 1.8)
			_ink_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
			_ink_material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
			_ink_material.cull_mode = BaseMaterial3D.CULL_DISABLED
		_ink_material.albedo_color = Color(color, 0.0)
		_ink_material.emission = color
		_ink_column = ShapeKit.no_shadow(ShapeKit.cylinder("InkColumn", INK_COLUMN_RADIUS, INK_COLUMN_RADIUS * 1.15, 1.0,
			Vector3(0.0, INK_COLUMN_TOP - 0.5, 0.0), _ink_material, 16))
		_ink_column.visible = false
		add_child(_ink_column)


## Plays the choreography out: the card and the ink column, keyed on its clock
## (the arm itself moves on the animator's overlay clip).
func _update_choreography(delta: float) -> void:
	if _choreo == Choreography.NONE:
		return
	_choreo_time += delta
	var length: float = POCKET_DRAW_TIME
	match _choreo:
		Choreography.OVERHEAD_BLESSING:
			_play_blessing(_choreo_time)
			length = BLESSING_TIME
		Choreography.POCKET_PULL:
			_play_pocket_pull(_choreo_time)
			length = POCKET_PULL_DURATION_SEC
		_:
			_play_pocket_draw(_choreo_time)
	if is_instance_valid(_card) and _card.visible:
		_card_peak = maxf(_card_peak, _card.global_position.y + CARD_SIZE.y * 0.5 - global_position.y)
	if is_instance_valid(_overhead_card) and _overhead_card.visible:
		_card_peak = maxf(_card_peak, _overhead_card.global_position.y + CARD_SIZE.y * POCKET_PULL_CARD_SCALE * 0.5 - global_position.y)
	if _choreo_time >= length:
		var finished: Choreography = _choreo
		_end_choreography()
		if finished == Choreography.POCKET_PULL:
			_finish_pocket_pull_flourish()


## 0-0.25 s to the pocket as the weapon is put away; up overhead with the card
## by 0.55; ink pours down to 1.05; back to the pocket by 1.3; the weapon drawn by 1.5.
func _play_blessing(t: float) -> void:
	_card.visible = t >= 0.25 and t < 1.25
	if is_instance_valid(_weapon):
		_weapon.visible = t < 0.12 or t >= 1.3
	if is_instance_valid(_ink_column):
		# The column pours down from 2.5 m, holds, then fades.
		var pour: float = smoothstep(0.55, 0.85, t)
		var fade: float = 1.0 - smoothstep(0.95, 1.2, t)
		_ink_column.visible = t >= 0.55 and t < 1.2
		var height: float = maxf(0.05, INK_COLUMN_TOP * pour)
		_ink_column.scale = Vector3(1.0, height, 1.0)
		_ink_column.position = Vector3(0.0, INK_COLUMN_TOP - height * 0.5, 0.0)
		_ink_material.albedo_color = Color(_choreo_color, 0.42 * fade)


## 0-0.08 s the off hand dips to the pocket; to 0.3 it sweeps the card along
## the weapon as it ignites; to 0.42 it's back, the card tucked away.
func _play_pocket_draw(t: float) -> void:
	_card.visible = t >= 0.08 and t < 0.36


func _end_choreography() -> void:
	if _choreo == Choreography.NONE:
		return
	if is_instance_valid(_weapon):
		_weapon.visible = true
	if is_instance_valid(_card):
		_card.queue_free()
	if is_instance_valid(_ink_column):
		_ink_column.queue_free()
	if is_instance_valid(_overhead_card):
		_overhead_card.queue_free()
	_card = null
	_ink_column = null
	_overhead_card = null
	_choreo = Choreography.NONE


# --- The Seal-and-Tuck Grimoire (docs/everwood_equipment_grimoire_architecture.md) ------------

## The Wingfeather youth silhouette (§2.1), read from the 4.8 m camera: the head
## 1.22x, the hands 1.28x, the boots 1.18x and the weapon 1.25x, with a Male
## Youth's shoulders 4% wider or a Female Youth's mantle flared 8%. All of it is
## bone pose scale on the same rig, so the hitbox, pace and clips never change.
func apply_wingfeather_youth_proportions(body_type: int) -> void:
	var male: bool = body_type == PlayerLoadoutResource.YouthBodyType.BODY_MALE_YOUTH
	_body_type = body_type
	_current_youth_scales = {
		"head": YOUTH_HEAD_SCALE,
		"hand": YOUTH_HAND_SCALE,
		"foot": YOUTH_FOOT_SCALE,
		"weapon": YOUTH_WEAPON_SCALE,
		"shoulder": YOUTH_MALE_SHOULDER if male else YOUTH_FEMALE_SHOULDER,
		"mantle": YOUTH_MALE_MANTLE if male else YOUTH_FEMALE_MANTLE,
		"heads_tall": YOUTH_HEADS_TALL,
	}
	if not has_rig():
		return
	const B = HeroRigBuilder.Bone
	skeleton.set_bone_pose_scale(B.HEAD, YOUTH_HEAD_SCALE)
	skeleton.set_bone_pose_scale(B.HAND_L, YOUTH_HAND_SCALE)
	skeleton.set_bone_pose_scale(B.HAND_R, YOUTH_HAND_SCALE)
	skeleton.set_bone_pose_scale(B.FOOT_L, YOUTH_FOOT_SCALE)
	skeleton.set_bone_pose_scale(B.FOOT_R, YOUTH_FOOT_SCALE)
	# A clavicle's local Y runs along it to the shoulder, so its width is its Y.
	var shoulder: Vector3 = _current_youth_scales["shoulder"]
	var along: Vector3 = Vector3(1.0, shoulder.x, 1.0)
	skeleton.set_bone_pose_scale(B.CLAVICLE_L, along)
	skeleton.set_bone_pose_scale(B.CLAVICLE_R, along)
	# The mantle hangs from the first cloak bone; it flares across and out, never down.
	skeleton.set_bone_pose_scale(B.CLOAK_01, _current_youth_scales["mantle"])
	if is_instance_valid(_weapon_mount):
		_weapon_mount.scale = Vector3.ONE * (_youth_weapon_scale() if _stowed else _youth_weapon_scale() / _youth_hand_scale())
	if is_instance_valid(_shield):
		_shield.scale = Vector3.ONE * (_youth_weapon_scale() / _youth_hand_scale() if _shield.get_parent() == socket(HeroRigBuilder.OFF_HAND_SOCKET)
			else _youth_weapon_scale())


## The scales in force ("head", "hand", "foot", "weapon", "shoulder", "mantle"), empty before any were applied.
func get_current_youth_scales() -> Dictionary:
	return _current_youth_scales


## The youth silhouette applied (PlayerLoadoutResource.YouthBodyType), -1 for the classic rig.
func youth_body_type() -> int:
	return _body_type


func _youth_weapon_scale() -> float:
	return YOUTH_WEAPON_SCALE.x if _body_type >= 0 else 1.0


func _youth_hand_scale() -> float:
	return YOUTH_HAND_SCALE.x if _body_type >= 0 else 1.0


## Dresses the weapon, the off hand and the mantle in a tier's recipe and the
## seals pressed on them (§3.2, §6.6): the same meshes, new uniforms. The weapon
## wears the shader as a next_pass over its sculpt; a buckler crest on the off
## hand and a band at the collar wear it outright, and show only while sealed.
func apply_equipment_tier_and_seals(catalog: ArsenalCatalog, loadout: PlayerLoadoutResource) -> void:
	_ensure_seal_materials()
	var tier: EquipmentTierResource = catalog.get_tier(loadout.equipped_tier_id) if loadout != null else null
	if tier == null:
		return
	_applied_tier_id = tier.tier_id
	var weapon_seal: ScribeCardResource = catalog.get_card(loadout.weapon_seal_card_id)
	var offhand_seal: ScribeCardResource = catalog.get_card(loadout.offhand_seal_card_id)
	var mantle_seal: ScribeCardResource = catalog.get_card(loadout.mantle_seal_card_id)
	_apply_tier_to_material(_weapon_seal_pass, tier, weapon_seal, 0.5, 0.2, WEAPON_SEAL_BLEND)
	_apply_tier_to_material(_offhand_seal_material, tier, offhand_seal, 0.5, 0.5, 1.0)
	_apply_tier_to_material(_mantle_seal_material, tier, mantle_seal, 0.5, 0.6, 1.0)
	_attach_weapon_seal_pass()
	if has_rig():
		_ensure_offhand_crest().visible = offhand_seal != null
		_ensure_mantle_band().visible = mantle_seal != null
	_seal_state = {
		"tier_id": tier.tier_id,
		"weapon_sealed": weapon_seal != null,
		"offhand_sealed": offhand_seal != null,
		"mantle_sealed": mantle_seal != null,
		"weapon_seal": weapon_seal.card_id if weapon_seal != null else &"",
		"offhand_seal": offhand_seal.card_id if offhand_seal != null else &"",
		"mantle_seal": mantle_seal.card_id if mantle_seal != null else &"",
	}


## The tier and seals shown now ("tier_id", "weapon_sealed", ...), empty before any were applied.
func seal_state() -> Dictionary:
	return _seal_state


## The seal materials, for checks: the weapon's pass, the off hand's and the mantle's.
func seal_materials() -> Array[ShaderMaterial]:
	_ensure_seal_materials()
	return [_weapon_seal_pass, _offhand_seal_material, _mantle_seal_material]


func _ensure_seal_materials() -> void:
	if _weapon_seal_pass != null:
		return
	_weapon_seal_pass = ShaderMaterial.new()
	_offhand_seal_material = ShaderMaterial.new()
	_mantle_seal_material = ShaderMaterial.new()
	for material: ShaderMaterial in [_weapon_seal_pass, _offhand_seal_material, _mantle_seal_material]:
		material.shader = SEAL_SHADER
	_weapon_seal_pass.set_shader_parameter(&"base_blend", WEAPON_SEAL_BLEND)


func _apply_tier_to_material(material: ShaderMaterial, tier: EquipmentTierResource, seal_card: ScribeCardResource,
		band_center: float, band_width: float, blend: float) -> void:
	if material == null:
		return
	var recipe: Dictionary = tier.shader_uniforms()
	for uniform: String in recipe:
		material.set_shader_parameter(StringName(uniform), recipe[uniform])
	material.set_shader_parameter(&"seal_band_center", band_center)
	material.set_shader_parameter(&"seal_band_width", band_width)
	material.set_shader_parameter(&"base_blend", blend)
	if seal_card != null:
		material.set_shader_parameter(&"has_scribe_seal", true)
		material.set_shader_parameter(&"ink_primary_color", seal_card.ink_primary_color)
		material.set_shader_parameter(&"ink_secondary_color", seal_card.ink_secondary_color)
		material.set_shader_parameter(&"foil_grade", int(seal_card.foil_grade))
	else:
		material.set_shader_parameter(&"has_scribe_seal", false)
		material.set_shader_parameter(&"foil_grade", 0)


## The weapon's sculpt keeps its own atelier material; the seal shader rides it as a next_pass.
func _attach_weapon_seal_pass() -> void:
	if _weapon_seal_pass == null or _applied_tier_id == &"":
		return
	for material: Material in _weapon_materials:
		if material != _weapon_seal_pass:
			material.next_pass = _weapon_seal_pass


## The buckler crest: a disc on the off hand's forearm (on the Greatshield's face for a Shield-Sworn).
func _ensure_offhand_crest() -> MeshInstance3D:
	if is_instance_valid(_offhand_crest):
		return _offhand_crest
	_offhand_crest = ShapeKit.no_shadow(ShapeKit.cylinder("SealCrest", CREST_RADIUS, CREST_RADIUS, CREST_THICKNESS,
		Vector3(-0.1, -0.13, -0.045), _offhand_seal_material))
	_offhand_crest.rotation = Vector3(PI * 0.5, 0.0, 0.0)
	socket(HeroRigBuilder.OFF_HAND_SOCKET).add_child(_offhand_crest)
	return _offhand_crest


## The mantle band: a ring at the collar, hung from the chest so it rides the hero's lean.
func _ensure_mantle_band() -> MeshInstance3D:
	if is_instance_valid(_mantle_band):
		return _mantle_band
	_mantle_band = ShapeKit.no_shadow(ShapeKit.torus("SealMantleBand", MANTLE_BAND_RADIUS - MANTLE_BAND_WIDTH, MANTLE_BAND_RADIUS,
		Vector3(0.0, MANTLE_BAND_RISE, 0.0), _mantle_seal_material))
	socket(HeroRigBuilder.BACK_STOW_SOCKET).add_child(_mantle_band)
	return _mantle_band


## The 18-frame (0.30 s) Pocket-Pull (§4.2, §6.6), in the hero's own space: the
## off hand darts to the pouch (frames 1-5), whips a 1.6x glowing card high
## overhead (6-12) and slams its light into the weapon (13-18) as every seal
## flares and the swing trail takes the card's ink. No Camera3D is touched: the
## 4.8 m split-screen view never zooms, cuts or turns for it.
func play_pocket_pull_flourish(catalog: ArsenalCatalog, card_id: StringName, slot_index: int) -> void:
	var card: ScribeCardResource = catalog.get_card(card_id) if catalog != null else null
	if card == null:
		return
	_ensure_seal_materials()
	_is_flourishing = true
	_flourish_card = card_id
	_flourish_slot = slot_index
	_pocket_pulls += 1
	_seal_flare = POCKET_PULL_FLARE
	_push_seal_flare()
	pocket_pull_started.emit(card_id, slot_index)
	if has_rig():
		_start_choreography(Choreography.POCKET_PULL, card.ink_primary_color)
		_overhead_card = _build_overhead_card(card)
	elif is_inside_tree():
		var timer: SceneTreeTimer = get_tree().create_timer(POCKET_PULL_DURATION_SEC)
		timer.timeout.connect(_finish_pocket_pull_flourish)
	else:
		_finish_pocket_pull_flourish()


## Whether a Pocket-Pull is in flight, and how many have played on this hero.
func is_flourishing() -> bool:
	return _is_flourishing


func pocket_pull_count() -> int:
	return _pocket_pulls


## The seals' ignition flare right now (2.2 at the slam, fading from 0.75 after).
func seal_flare() -> float:
	return _seal_flare


## The 1.6x card raised overhead: a glowing slab in the card's inks with gilt filigree rails, corner rosettes, and a Sign emblem, its top under 2.5 m.
func _build_overhead_card(card: ScribeCardResource) -> MeshInstance3D:
	var face: StandardMaterial3D = StorybookMaterial.glowing(VELLUM_COLOR.lerp(card.ink_secondary_color, 0.35), CARD_GLOW)
	face.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	var size: Vector3 = CARD_SIZE * POCKET_PULL_CARD_SCALE
	var height: float = minf(POCKET_PULL_CARD_HEIGHT, POCKET_PULL_CARD_CAP - size.y * 0.5)
	var raised: MeshInstance3D = ShapeKit.no_shadow(ShapeKit.box("OverheadCard", size, Vector3(0.0, height, 0.0), face))
	var glyph: int = ArsenalCatalog.current.sign_seal(card.scribe_sign).glyph if ArsenalCatalog.current != null and card.scribe_sign != ScribeSignResource.Sign.NONE else 1
	_decorate_card_plane(raised, size, card.ink_primary_color, glyph, 2.0)
	raised.visible = false
	add_child(raised)
	return raised


## Frames a 3D vellum card plane with a glowing SignHalo, gilt-brass border rails, 4 corner rosettes, and a double-sided Sign emblem.
static func _decorate_card_plane(card_mesh: MeshInstance3D, size: Vector3, color: Color, glyph: int, halo_mult: float = 1.0) -> void:
	var halo: StandardMaterial3D = StorybookMaterial.glowing(color, 2.2)
	halo.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	halo.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	halo.albedo_color = Color(color, 0.7)
	card_mesh.add_child(ShapeKit.no_shadow(ShapeKit.box("SignHalo", Vector3(size.x + CARD_HALO * halo_mult, size.y + CARD_HALO * halo_mult, size.z * 0.4),
		Vector3.ZERO, halo)))
	var gilt_mat: StandardMaterial3D = StorybookMaterial.glowing(GILT_TRIM_COLOR, 2.4)
	gilt_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	var rail_t: float = maxf(0.016, size.x * 0.08)
	var rail_z: float = size.z * 1.45
	card_mesh.add_child(ShapeKit.no_shadow(ShapeKit.box("FrameTop", Vector3(size.x + rail_t, rail_t, rail_z), Vector3(0.0, size.y * 0.5, 0.0), gilt_mat)))
	card_mesh.add_child(ShapeKit.no_shadow(ShapeKit.box("FrameBottom", Vector3(size.x + rail_t, rail_t, rail_z), Vector3(0.0, -size.y * 0.5, 0.0), gilt_mat)))
	card_mesh.add_child(ShapeKit.no_shadow(ShapeKit.box("FrameLeft", Vector3(rail_t, size.y + rail_t, rail_z), Vector3(-size.x * 0.5, 0.0, 0.0), gilt_mat)))
	card_mesh.add_child(ShapeKit.no_shadow(ShapeKit.box("FrameRight", Vector3(rail_t, size.y + rail_t, rail_z), Vector3(size.x * 0.5, 0.0, 0.0), gilt_mat)))
	for cx: float in [-1.0, 1.0]:
		for cy: float in [-1.0, 1.0]:
			var corner: MeshInstance3D = ShapeKit.no_shadow(ShapeKit.box("CornerRosette", Vector3(rail_t * 1.4, rail_t * 1.4, rail_z * 1.15),
				Vector3(cx * size.x * 0.5, cy * size.y * 0.5, 0.0), gilt_mat))
			corner.rotation.z = PI * 0.25
			card_mesh.add_child(corner)
	var emblem_mat: ShaderMaterial = ShaderMaterial.new()
	emblem_mat.shader = GLYPH_SEAL_SHADER
	emblem_mat.set_shader_parameter(&"hold", 1.0)
	emblem_mat.set_shader_parameter(&"intensity", 2.5)
	emblem_mat.set_shader_parameter(&"tint", color)
	emblem_mat.set_shader_parameter(&"glyph", glyph)
	var quad: QuadMesh = QuadMesh.new()
	var emblem_w: float = minf(size.x, size.y) * 0.78
	quad.size = Vector2(emblem_w, emblem_w)
	quad.material = emblem_mat
	for face_side: float in [-1.0, 1.0]:
		var emblem: MeshInstance3D = MeshInstance3D.new()
		emblem.name = "CardEmblemF" if face_side > 0.0 else "CardEmblemB"
		emblem.mesh = quad
		emblem.position = Vector3(0.0, 0.0, face_side * (size.z * 0.65))
		emblem.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		card_mesh.add_child(emblem)


## Frames 1-5 the small card leaves the pouch in the off hand; 6-12 the big one
## hangs overhead; 13-18 the slam: the hand card is tucked, the seals at their brightest.
func _play_pocket_pull(t: float) -> void:
	var frame: float = t * 60.0
	if is_instance_valid(_card):
		_card.visible = frame >= 3.0 and frame < 6.0
	if is_instance_valid(_overhead_card):
		_overhead_card.visible = frame >= 6.0 and frame < 13.0
		_overhead_card.rotation.y = sin(t * 14.0) * 0.25
	if frame >= 13.0:
		_seal_flare = POCKET_PULL_FLARE
		_push_seal_flare()


func _finish_pocket_pull_flourish() -> void:
	if not _is_flourishing:
		return
	_is_flourishing = false
	_seal_flare = POCKET_PULL_AFTERGLOW
	_push_seal_flare()
	var card_id: StringName = _flourish_card
	var slot: int = _flourish_slot
	_flourish_card = &""
	_flourish_slot = -1
	pocket_pull_completed.emit(card_id, slot)


## The afterglow fades once the pull is done.
func _update_seal_flare(delta: float) -> void:
	if _is_flourishing or _seal_flare <= 0.0:
		return
	_seal_flare = maxf(0.0, _seal_flare - AFTERGLOW_FADE_PER_SEC * delta)
	_push_seal_flare()


func _push_seal_flare() -> void:
	if _weapon_seal_pass == null or is_equal_approx(_seal_flare, _seal_flare_shown):
		return
	_seal_flare_shown = _seal_flare
	for material: ShaderMaterial in [_weapon_seal_pass, _offhand_seal_material, _mantle_seal_material]:
		material.set_shader_parameter(&"active_invocation_flare", _seal_flare)


static func _tint_children(root: Node3D, color: Color) -> void:
	for mesh: Node in root.get_children():
		var shape: MeshInstance3D = mesh as MeshInstance3D
		var material: StandardMaterial3D = (shape.mesh as PrimitiveMesh).material as StandardMaterial3D if shape != null else null
		if material != null:
			material.albedo_color = color
			material.emission = color


## The Flow-Link Pulse: a crisp white-gold ring that bursts out from the waist.
func flash_flow_ring() -> void:
	var ring: MeshInstance3D = MeshInstance3D.new()
	ring.name = "FlowLinkRing"
	var torus: TorusMesh = TorusMesh.new()
	torus.inner_radius = 0.82
	torus.outer_radius = 1.0
	torus.rings = 24
	torus.material = StorybookMaterial.glowing(ActorBase.FLOW_LINK_COLOR, 3.0)
	ring.mesh = torus
	ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ring.position = Vector3(0.0, FLOW_RING_HEIGHT, 0.0)
	ring.scale = Vector3.ONE * 0.4
	add_child(ring)
	var tween: Tween = ring.create_tween()
	tween.tween_property(ring, "scale", Vector3(FLOW_RING_RADIUS, 0.6, FLOW_RING_RADIUS), FLOW_RING_TIME).set_ease(Tween.EASE_OUT).set_trans(Tween.TRANS_CUBIC)
	tween.tween_callback(ring.queue_free)


## A Saffron-Gold Wayfarer Pennant unfurls over the hero for 3 s: the new
## level, and what it brought ("Hedgerow Iron Falchion").
func show_milestone_pennant(level: int, granted: String) -> void:
	if is_instance_valid(_pennant):
		_pennant.queue_free()
	_pennant = Node3D.new()
	_pennant.name = "WayfarerPennant"
	_pennant.position = Vector3(0.0, PENNANT_HEIGHT, 0.0)
	# On the hero itself, not the puppet, so it stays upright while they lean into swings.
	actor.add_child(_pennant)
	var pole: MeshInstance3D = ShapeKit.cylinder("Pole", 0.025, 0.025, 1.1, Vector3(-0.55, 0.0, 0.0), _cel(OAK_COLOR, PENNANT_COLOR))
	_pennant.add_child(pole)
	var cloth: Node3D = Node3D.new()
	cloth.name = "Cloth"
	cloth.position = Vector3(-0.55, 0.45, 0.0)
	_pennant.add_child(cloth)
	cloth.add_child(ShapeKit.box("Banner", Vector3(1.1, 0.42, 0.02), Vector3(0.55, -0.21, 0.0), StorybookMaterial.glowing(PENNANT_COLOR, 0.6)))
	cloth.add_child(ShapeKit.box("Hem", Vector3(1.1, 0.05, 0.03), Vector3(0.55, -0.44, 0.0), StorybookMaterial.glowing(PENNANT_COLOR.lightened(0.5), 1.2)))
	var title: Label3D = Label3D.new()
	title.name = "Title"
	title.text = "LEVEL %d" % level if granted == "" else "LEVEL %d\n%s" % [level, granted]
	title.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	title.no_depth_test = true
	title.font_size = 44
	title.outline_size = 12
	title.pixel_size = 0.006
	title.modulate = PENNANT_COLOR.lightened(0.35)
	title.position = Vector3(0.0, 0.75, 0.0)
	_pennant.add_child(title)
	cloth.scale = Vector3(0.05, 1.0, 1.0)
	var tween: Tween = _pennant.create_tween()
	tween.tween_property(cloth, "scale", Vector3.ONE, PENNANT_UNFURL).set_ease(Tween.EASE_OUT).set_trans(Tween.TRANS_BACK)
	tween.tween_interval(PENNANT_TIME - PENNANT_UNFURL * 2.0)
	tween.tween_property(cloth, "scale", Vector3(0.05, 1.0, 1.0), PENNANT_UNFURL)
	tween.tween_callback(_pennant.queue_free)


## The pennant over the hero right now, or null.
func milestone_pennant() -> Node3D:
	return _pennant if is_instance_valid(_pennant) and not _pennant.is_queued_for_deletion() else null


## Lights the whole hero (a hit flash or flow glow); black turns it off.
func set_glow(color: Color) -> void:
	for material: Material in materials:
		StorybookMaterial.set_glow(material, color)


## A cel material for the pennant's pole.
func _cel(color: Color, rim: Color) -> Material:
	return StorybookMaterial.actor(color, rim)


# --- Shackled Beast procedural harness, Maker-Seal & shatter FX -----------------

## Procedurally builds and attaches the physical shackle harness, collision body,
## and 0.5 m inverted Maker-Seal decal onto `target_skeleton`'s neck/spine bone
## (or onto `fallback_root` / `self` when no skeleton is present).
func attach_shackle(beast: ShackledBeastResource, target_skeleton: Skeleton3D = null, fallback_root: Node3D = null,
		body_radius: float = 0.65, body_height: float = 1.2) -> Node3D:
	_clear_shackle()
	_shackle_resource = beast
	_shackle_glimmer_active = false
	_shackle_upright = false
	_shackle_shattered = false
	var mount_parent: Node3D = fallback_root if fallback_root != null else self
	var anchor: Node3D = null
	var collar_offset: Vector3 = Vector3(0.0, body_height * 0.66, -body_radius * 0.45)
	if target_skeleton != null:
		var bone_name: String = _pick_shackle_bone(target_skeleton, beast)
		if bone_name != "":
			var attachment: BoneAttachment3D = BoneAttachment3D.new()
			attachment.name = "ShackleBoneAttachment"
			attachment.bone_name = bone_name
			target_skeleton.add_child(attachment)
			anchor = attachment
			collar_offset = Vector3.ZERO
	if anchor == null:
		anchor = Node3D.new()
		anchor.name = "ShackleMount"
		mount_parent.add_child(anchor)
	_shackle_anchor = anchor
	var native_col: Color = SHACKLE_SIGN_COLORS.get(beast.native_sign, SHACKLE_SIGN_COLORS[ScribeSignResource.Sign.NONE])
	_shackle_material = ShaderMaterial.new()
	_shackle_material.shader = SHACKLE_HARNESS_SHADER
	_shackle_material.set_shader_parameter(&"shackle_sign_color", native_col)
	_shackle_material.set_shader_parameter(&"base_metal_color", _shackle_base_color(beast.shackle_mesh_type))
	_shackle_material.set_shader_parameter(&"emissive_strength", SHACKLE_DEFAULT_EMISSIVE)

	_shackle_collar = Node3D.new()
	_shackle_collar.name = "ShackleCollar"
	_shackle_collar.position = collar_offset
	_shackle_anchor.add_child(_shackle_collar)
	var ring_r: float = clampf(body_radius * 0.68, 0.24, 0.85)
	var ring_mesh: TorusMesh = TorusMesh.new()
	ring_mesh.inner_radius = maxf(0.08, ring_r - 0.085)
	ring_mesh.outer_radius = ring_r
	ring_mesh.rings = 16
	ring_mesh.ring_segments = 10
	ring_mesh.material = _shackle_material
	var ring: MeshInstance3D = MeshInstance3D.new()
	ring.name = "HarnessRing"
	ring.mesh = ring_mesh
	ring.rotation.x = deg_to_rad(68.0)
	ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_shackle_collar.add_child(ring)
	_build_shackle_archetype_details(_shackle_collar, beast, ring_r)

	_shackle_collider = StaticBody3D.new()
	_shackle_collider.name = "ShackleCollider"
	_shackle_collider.collision_layer = 0
	_shackle_collider.collision_mask = 0
	_shackle_collision_shape = CollisionShape3D.new()
	_shackle_collision_shape.name = "ShackleCollisionShape"
	var cyl: CylinderShape3D = CylinderShape3D.new()
	cyl.radius = ring_r
	cyl.height = 0.22
	_shackle_collision_shape.shape = cyl
	_shackle_collision_shape.disabled = false
	_shackle_collider.add_child(_shackle_collision_shape)
	_shackle_collar.add_child(_shackle_collider)

	_shackle_clasp = Node3D.new()
	_shackle_clasp.name = "ShackleClasp"
	_shackle_clasp.position = collar_offset + Vector3(0.0, ring_r * 0.72 + 0.16, -ring_r * 0.48)
	_shackle_anchor.add_child(_shackle_clasp)

	_shackle_decal_material = ShaderMaterial.new()
	_shackle_decal_material.shader = SHACKLE_DECAL_SHADER
	_shackle_decal_material.set_shader_parameter(&"sign_color", SHACKLE_DARK_INK_COLOR)
	_shackle_decal_material.set_shader_parameter(&"dark_ink_color", SHACKLE_DARK_INK_COLOR)
	_shackle_decal_material.set_shader_parameter(&"glyph", ShackledBeastResource.sign_glyph(beast.native_sign))
	_shackle_decal_material.set_shader_parameter(&"emissive_brightness", SHACKLE_DECAL_DEFAULT_EMISSIVE)
	_shackle_decal_material.set_shader_parameter(&"active_glimmer", 0.0)

	var quad: QuadMesh = QuadMesh.new()
	quad.size = SHACKLE_DECAL_SIZE
	quad.material = _shackle_decal_material
	_shackle_decal = MeshInstance3D.new()
	_shackle_decal.name = "MakerSealDecal"
	_shackle_decal.mesh = quad
	# Inverted 180-degree pitch by default until Phase C Flow-Link re-stamping.
	_shackle_decal.rotation = Vector3(PI, 0.0, 0.0)
	_shackle_decal.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_shackle_clasp.add_child(_shackle_decal)
	return _shackle_anchor


## Switches the shackle & 0.5 m Maker-Seal decal between dark inverted Deep-Ink
## and the 2.8x counter-Sign Glimmer-Spot glow.
func set_shackle_glimmer(active: bool, counter_sign: int = ScribeSignResource.Sign.NONE) -> void:
	_shackle_glimmer_active = active
	if _shackle_decal_material == null or _shackle_material == null or _shackle_resource == null:
		return
	if active:
		var use_sign: int = counter_sign if counter_sign != ScribeSignResource.Sign.NONE else _shackle_resource.counter_sign
		var counter_col: Color = SHACKLE_SIGN_COLORS.get(use_sign, SHACKLE_SIGN_COLORS[ScribeSignResource.Sign.NONE])
		_shackle_decal_material.set_shader_parameter(&"sign_color", counter_col)
		_shackle_decal_material.set_shader_parameter(&"glyph", ShackledBeastResource.sign_glyph(use_sign))
		_shackle_decal_material.set_shader_parameter(&"emissive_brightness", SHACKLE_GLIMMER_EMISSIVE)
		_shackle_decal_material.set_shader_parameter(&"active_glimmer", 1.0)
		_shackle_material.set_shader_parameter(&"shackle_sign_color", counter_col)
		_shackle_material.set_shader_parameter(&"emissive_strength", SHACKLE_GLIMMER_EMISSIVE)
	elif not _shackle_upright:
		var native_col: Color = SHACKLE_SIGN_COLORS.get(_shackle_resource.native_sign, SHACKLE_SIGN_COLORS[ScribeSignResource.Sign.NONE])
		_shackle_decal_material.set_shader_parameter(&"sign_color", SHACKLE_DARK_INK_COLOR)
		_shackle_decal_material.set_shader_parameter(&"glyph", ShackledBeastResource.sign_glyph(_shackle_resource.native_sign))
		_shackle_decal_material.set_shader_parameter(&"emissive_brightness", SHACKLE_DECAL_DEFAULT_EMISSIVE)
		_shackle_decal_material.set_shader_parameter(&"active_glimmer", 0.0)
		_shackle_material.set_shader_parameter(&"shackle_sign_color", native_col)
		_shackle_material.set_shader_parameter(&"emissive_strength", SHACKLE_DEFAULT_EMISSIVE)


## Tweens the inverted Maker-Seal decal by pi radians (180 degrees upright) over 0.25 s.
func play_shackle_restamp() -> Tween:
	_shackle_upright = true
	_shackle_glimmer_active = false
	if _shackle_decal_material != null and _shackle_resource != null:
		var seal_col: Color = SHACKLE_SIGN_COLORS.get(_shackle_resource.counter_sign, GILT_TRIM_COLOR)
		_shackle_decal_material.set_shader_parameter(&"sign_color", seal_col)
		_shackle_decal_material.set_shader_parameter(&"glyph", ShackledBeastResource.sign_glyph(_shackle_resource.counter_sign))
		_shackle_decal_material.set_shader_parameter(&"emissive_brightness", SHACKLE_UPRIGHT_EMISSIVE)
		_shackle_decal_material.set_shader_parameter(&"active_glimmer", 2.0)
	if not is_instance_valid(_shackle_decal):
		return null
	var target_x: float = _shackle_decal.rotation.x - PI
	if not _shackle_decal.is_inside_tree():
		_shackle_decal.rotation.x = target_x
		return null
	var tween: Tween = _shackle_decal.create_tween()
	tween.tween_property(_shackle_decal, "rotation:x", target_x, SHACKLE_RESTAMP_DURATION).set_ease(Tween.EASE_OUT).set_trans(Tween.TRANS_BACK)
	return tween


## Detaches the binding shackle mesh, disables its collider, and triggers a
## procedural GPUParticles3D burst of iron/stone shards.
func shatter_shackle() -> void:
	if _shackle_shattered:
		return
	_shackle_shattered = true
	_shackle_glimmer_active = false
	if is_instance_valid(_shackle_collision_shape):
		_shackle_collision_shape.disabled = true
	if is_instance_valid(_shackle_collider):
		_shackle_collider.collision_layer = 0
		_shackle_collider.collision_mask = 0
	var burst_at: Vector3 = _shackle_collar.global_position if is_instance_valid(_shackle_collar) and _shackle_collar.is_inside_tree() else global_position + Vector3.UP
	if is_instance_valid(_shackle_collar):
		_shackle_collar.visible = false
		var parent_node: Node = _shackle_collar.get_parent()
		if parent_node != null:
			parent_node.remove_child(_shackle_collar)
		_shackle_detached.append(_shackle_collar)
	_spawn_shackle_shard_burst(burst_at)


## Emits a brief metallic spark burst when an un-coated blow clangs off armor.
func spawn_deflection_sparks(at_world: Vector3) -> GPUParticles3D:
	var sparks: GPUParticles3D = _build_shard_particles("DeflectionSparks", 12, 0.35, Color(1.0, 0.84, 0.42), 0.045, 5.5)
	var holder: Node = actor.get_parent() if actor != null and actor.get_parent() != null else self
	if holder.is_inside_tree():
		holder.add_child(sparks)
		sparks.global_position = at_world
	else:
		add_child(sparks)
		sparks.position = Vector3(0.0, 0.8, 0.0)
	sparks.emitting = true
	if holder.is_inside_tree() and holder.get_tree() != null:
		var cleanup: SceneTreeTimer = holder.get_tree().create_timer(0.6)
		cleanup.timeout.connect(func() -> void:
			if is_instance_valid(sparks):
				sparks.queue_free())
	return sparks


func shackle_node() -> Node3D:
	return _shackle_anchor if is_instance_valid(_shackle_anchor) else null


func shackle_collar() -> Node3D:
	return _shackle_collar if is_instance_valid(_shackle_collar) else null


func shackle_seal_decal() -> MeshInstance3D:
	return _shackle_decal if is_instance_valid(_shackle_decal) else null


func shackle_material() -> ShaderMaterial:
	return _shackle_material


func shackle_seal_material() -> ShaderMaterial:
	return _shackle_decal_material


func shackle_collider() -> StaticBody3D:
	return _shackle_collider if is_instance_valid(_shackle_collider) else null


func shackle_collision_shape() -> CollisionShape3D:
	return _shackle_collision_shape if is_instance_valid(_shackle_collision_shape) else null


func shackle_particles() -> GPUParticles3D:
	return _shackle_particles if is_instance_valid(_shackle_particles) else null


func is_shackle_upright() -> bool:
	return _shackle_upright


func is_shackle_shattered() -> bool:
	return _shackle_shattered


func is_shackle_glimmer_active() -> bool:
	return _shackle_glimmer_active


func _clear_shackle() -> void:
	if is_instance_valid(_shackle_anchor):
		var parent_node: Node = _shackle_anchor.get_parent()
		if parent_node != null:
			parent_node.remove_child(_shackle_anchor)
		_shackle_anchor.queue_free()
	_shackle_anchor = null
	_shackle_collar = null
	_shackle_clasp = null
	_shackle_decal = null
	_shackle_material = null
	_shackle_decal_material = null
	_shackle_collider = null
	_shackle_collision_shape = null


func _spawn_shackle_shard_burst(burst_at: Vector3) -> void:
	var burst_col: Color = _shackle_base_color(_shackle_resource.shackle_mesh_type if _shackle_resource != null else &"BOG_IRON_COLLAR").lightened(0.25)
	_shackle_particles = _build_shard_particles("ShackleShatterParticles", 24, 0.75, burst_col, 0.08, 6.5)
	var holder: Node = actor.get_parent() if actor != null and actor.get_parent() != null else self
	if holder.is_inside_tree():
		holder.add_child(_shackle_particles)
		_shackle_particles.global_position = burst_at
	else:
		add_child(_shackle_particles)
		_shackle_particles.position = Vector3(0.0, 0.8, 0.0)
	_shackle_particles.emitting = true


func _build_shard_particles(node_name: String, count: int, lifetime_sec: float, tint: Color, size_m: float, speed_mps: float) -> GPUParticles3D:
	var particles: GPUParticles3D = GPUParticles3D.new()
	particles.name = node_name
	particles.amount = count
	particles.lifetime = lifetime_sec
	particles.one_shot = true
	particles.explosiveness = 1.0
	particles.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var mat: ParticleProcessMaterial = ParticleProcessMaterial.new()
	mat.direction = Vector3(0.0, 0.7, 0.0)
	mat.spread = 180.0
	mat.initial_velocity_min = speed_mps * 0.5
	mat.initial_velocity_max = speed_mps
	mat.gravity = Vector3(0.0, -12.0, 0.0)
	mat.scale_min = 0.7
	mat.scale_max = 1.35
	particles.process_material = mat
	var shard: BoxMesh = BoxMesh.new()
	shard.size = Vector3(size_m, size_m * 0.55, size_m * 1.4)
	var shard_mat: StandardMaterial3D = StorybookMaterial.glowing(tint, 1.5)
	shard.material = shard_mat
	particles.draw_pass_1 = shard
	return particles


func _build_shackle_archetype_details(root_node: Node3D, beast: ShackledBeastResource, ring_r: float) -> void:
	match beast.shackle_mesh_type:
		&"GRAVE_SLATE_CLAMPS":
			for side: float in [-1.0, 1.0]:
				var slate: MeshInstance3D = ShapeKit.no_shadow(ShapeKit.box("SlatePlate",
					Vector3(0.14, 0.28, 0.36), Vector3(side * ring_r * 0.9, 0.04, 0.0), _shackle_material))
				slate.rotation.z = side * 0.35
				root_node.add_child(slate)
		&"GRANITE_TOR_BITTS":
			for side: float in [-1.0, 1.0]:
				var bitt: MeshInstance3D = ShapeKit.no_shadow(ShapeKit.cylinder("GraniteBitt",
					0.08, 0.11, 0.28, Vector3(side * ring_r * 0.75, -0.18, 0.0), _shackle_material, 6))
				root_node.add_child(bitt)
		&"CRUCIBLE_BRONZE_CROWN":
			for side: float in [-1.0, 1.0]:
				var plate: MeshInstance3D = ShapeKit.no_shadow(ShapeKit.cylinder("BronzeCrownBar",
					0.055, 0.07, 0.42, Vector3(side * ring_r * 0.65, 0.22, -0.1), _shackle_material, 6))
				plate.rotation = Vector3(0.25, 0.0, side * -0.45)
				root_node.add_child(plate)
		_:
			for idx: int in 4:
				var a: float = TAU * float(idx) / 4.0 + PI * 0.25
				var spike: MeshInstance3D = ShapeKit.no_shadow(ShapeKit.cylinder("IronSpike%d" % idx,
					0.02, 0.055, 0.16, Vector3(cos(a) * ring_r, sin(a) * ring_r * 0.35, sin(a) * ring_r), _shackle_material, 6))
				spike.rotation = Vector3(0.0, -a, PI * 0.5)
				root_node.add_child(spike)


static func _pick_shackle_bone(target_skeleton: Skeleton3D, beast: ShackledBeastResource) -> String:
	var candidates: Array[String] = ["Neck", "Chest", "Spine"]
	if beast.shackle_mesh_type == &"CRUCIBLE_BRONZE_CROWN":
		candidates = ["Head", "Neck", "Chest"]
	elif beast.shackle_mesh_type == &"GRAVE_SLATE_CLAMPS":
		candidates = ["Chest", "Spine", "Neck"]
	for candidate: String in candidates:
		if target_skeleton.find_bone(candidate) >= 0:
			return candidate
	return ""


static func _shackle_base_color(mesh_type: StringName) -> Color:
	match mesh_type:
		&"GRAVE_SLATE_CLAMPS":
			return Color(0.22, 0.24, 0.27)
		&"GRANITE_TOR_BITTS":
			return Color(0.32, 0.31, 0.33)
		&"CRUCIBLE_BRONZE_CROWN":
			return Color(0.38, 0.25, 0.15)
	return Color(0.16, 0.15, 0.17)
