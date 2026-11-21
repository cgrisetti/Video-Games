## Canonical metadata for a Shackled Beast coerced by The First-Quiet:
## its inverted Maker-Seal, Bog-Iron Harness or stone clamps, counter Sign,
## nursery rhyme couplet, and Un-Boggarting stewardship outcome.
class_name ShackledBeastResource
extends Resource

enum BeastArchetype {
	FURROW_WOLF,
	BRAMBLE_BADGER,
	CRAG_HAWK,
	HIGHLAND_STAG,
}

const SIGN_PALETTE: Dictionary[int, Color] = {
	ScribeSignResource.Sign.NONE: Color(0.9, 0.9, 0.9),
	ScribeSignResource.Sign.SIGN_IRON_ROOT: Color("#D9822B"),
	ScribeSignResource.Sign.SIGN_RIME_GALE: Color("#4BC4E5"),
	ScribeSignResource.Sign.SIGN_WARM_HEARTH: Color("#F26419"),
	ScribeSignResource.Sign.SIGN_STAR_TIDE: Color("#5C4AE4"),
}

const ARCHETYPE_VARIANT_IDS: Dictionary[int, StringName] = {
	BeastArchetype.FURROW_WOLF: &"shackled_furrow_wolf",
	BeastArchetype.BRAMBLE_BADGER: &"shackled_bramble_badger",
	BeastArchetype.CRAG_HAWK: &"shackled_crag_hawk",
	BeastArchetype.HIGHLAND_STAG: &"shackled_highland_stag",
}

@export var archetype: BeastArchetype = BeastArchetype.FURROW_WOLF
@export var beast_name: StringName = &"Furrow-Wolf"
@export var native_sign: ScribeSignResource.Sign = ScribeSignResource.Sign.SIGN_IRON_ROOT
@export var counter_sign: ScribeSignResource.Sign = ScribeSignResource.Sign.SIGN_WARM_HEARTH
@export var uninked_physical_deflection_mult: float = 0.50
@export var shackle_mesh_type: StringName = &"BOG_IRON_COLLAR"
@export_multiline var hud_rhyme_couplet: String = "Cold iron binds the wolf in pain, / Feed him a coal to break his chain!"
@export var unboggart_release_mode: StringName = &"STEWARD_CACHE_TRACKER"
@export var reward_chimes: int = 35

@export_group("Stewardship & Encounter Tuning")
@export var latin_name: String = "Canis rusticus"
@export var zone_id: StringName = MythopoeticAtlas.BARLEY_BRIDGE_MEADOW
@export var shackle_title: String = "Bog-Iron Furrow-Harness"
@export var threat_mechanic: StringName = &"TETHERED_PACK_CHARGE"
@export var glimmer_duration_sec: float = 6.0
@export var bravery_counter_poise_damage: float = 105.0
@export var challenge_roar_frames: int = 0
@export var steward_duration_sec: float = 600.0
@export var sanctuary_aura_radius_m: float = 6.0
@export var dive_orbit_altitude_m: float = 5.2
@export var variant_id: StringName = &"shackled_furrow_wolf"
@export var encounter_id: StringName = &"shackled_furrow_wolf"


## Canonical RGB tint for any Scribe Sign on shackles and Maker-Seals.
static func sign_color(scribe_sign: int) -> Color:
	return SIGN_PALETTE.get(scribe_sign, SIGN_PALETTE[ScribeSignResource.Sign.NONE])


## Canonical glyph index (ScribeSignResource.Glyph) for a Scribe Sign.
static func sign_glyph(scribe_sign: int) -> int:
	match scribe_sign:
		ScribeSignResource.Sign.SIGN_IRON_ROOT:
			return ScribeSignResource.Glyph.GEAR
		ScribeSignResource.Sign.SIGN_RIME_GALE:
			return ScribeSignResource.Glyph.STAR
		ScribeSignResource.Sign.SIGN_WARM_HEARTH:
			return ScribeSignResource.Glyph.SUN
		ScribeSignResource.Sign.SIGN_STAR_TIDE:
			return ScribeSignResource.Glyph.MOON
	return ScribeSignResource.Glyph.RING


## Builds the canonical ShackledBeastResource for `which`.
static func for_archetype(which: BeastArchetype) -> ShackledBeastResource:
	var made: ShackledBeastResource = ShackledBeastResource.new()
	made.archetype = which
	match which:
		BeastArchetype.FURROW_WOLF:
			made.beast_name = &"Furrow-Wolf"
			made.latin_name = "Canis rusticus"
			made.zone_id = MythopoeticAtlas.BARLEY_BRIDGE_MEADOW
			made.native_sign = ScribeSignResource.Sign.SIGN_IRON_ROOT
			made.counter_sign = ScribeSignResource.Sign.SIGN_WARM_HEARTH
			made.shackle_mesh_type = &"BOG_IRON_COLLAR"
			made.shackle_title = "Bog-Iron Furrow-Harness"
			made.threat_mechanic = &"TETHERED_PACK_CHARGE"
			made.hud_rhyme_couplet = "Cold iron binds the wolf in pain, / Feed him a coal to break his chain!"
			made.unboggart_release_mode = &"STEWARD_CACHE_TRACKER"
			made.reward_chimes = 35
			made.steward_duration_sec = 600.0
			made.variant_id = ARCHETYPE_VARIANT_IDS[BeastArchetype.FURROW_WOLF]
			made.encounter_id = made.variant_id
		BeastArchetype.BRAMBLE_BADGER:
			made.beast_name = &"Bramble-Badger"
			made.latin_name = "Meles silva"
			made.zone_id = MythopoeticAtlas.TIZZI_WED_GREEN
			made.native_sign = ScribeSignResource.Sign.SIGN_RIME_GALE
			made.counter_sign = ScribeSignResource.Sign.SIGN_IRON_ROOT
			made.shackle_mesh_type = &"GRAVE_SLATE_CLAMPS"
			made.shackle_title = "Grave-Slate & Root-Clamps"
			made.threat_mechanic = &"BULWARK_ROLL_FROST_SPUR"
			made.hud_rhyme_couplet = "When slate and root lock tight the soil, / Strike with the root to end the toil!"
			made.unboggart_release_mode = &"STEWARD_STILE_DIGGER"
			made.reward_chimes = 35
			made.variant_id = ARCHETYPE_VARIANT_IDS[BeastArchetype.BRAMBLE_BADGER]
			made.encounter_id = made.variant_id
		BeastArchetype.CRAG_HAWK:
			made.beast_name = &"Crag-Hawk"
			made.latin_name = "Accipiter montanus"
			made.zone_id = MythopoeticAtlas.BARROW_CRAG_CROSSING
			made.native_sign = ScribeSignResource.Sign.SIGN_STAR_TIDE
			made.counter_sign = ScribeSignResource.Sign.SIGN_RIME_GALE
			made.shackle_mesh_type = &"GRANITE_TOR_BITTS"
			made.shackle_title = "Granite-Tor Tether-Bitts"
			made.threat_mechanic = &"DIVE_BOMB_GALE_BUFFET"
			made.hud_rhyme_couplet = "The hawk is chained to stone and night, / Sing with the gale to grant him flight!"
			made.unboggart_release_mode = &"STEWARD_MAP_SCOUT"
			made.reward_chimes = 35
			made.dive_orbit_altitude_m = 5.2
			made.variant_id = ARCHETYPE_VARIANT_IDS[BeastArchetype.CRAG_HAWK]
			made.encounter_id = made.variant_id
		BeastArchetype.HIGHLAND_STAG:
			made.beast_name = &"Highland-Stag"
			made.latin_name = "Cervus nobilis"
			made.zone_id = MythopoeticAtlas.SUNKEN_CROWN_FALLS
			made.native_sign = ScribeSignResource.Sign.SIGN_WARM_HEARTH
			made.counter_sign = ScribeSignResource.Sign.SIGN_STAR_TIDE
			made.shackle_mesh_type = &"CRUCIBLE_BRONZE_CROWN"
			made.shackle_title = "Crucible-Bronze Brow-Crown"
			made.threat_mechanic = &"OVERHEATED_ANTLER_RAM"
			made.hud_rhyme_couplet = "A burning crown upon his brow, / Starlight and tide must calm him now!"
			made.unboggart_release_mode = &"STEWARD_SANCTUARY_AURA"
			made.reward_chimes = 35
			made.challenge_roar_frames = 45
			made.sanctuary_aura_radius_m = 6.0
			made.variant_id = ARCHETYPE_VARIANT_IDS[BeastArchetype.HIGHLAND_STAG]
			made.encounter_id = made.variant_id
	return made


## All four canonical Shackled Beast resources in roster order.
static func all_archetypes() -> Array[ShackledBeastResource]:
	var roster: Array[ShackledBeastResource] = []
	for archetype_id: int in [BeastArchetype.FURROW_WOLF, BeastArchetype.BRAMBLE_BADGER,
			BeastArchetype.CRAG_HAWK, BeastArchetype.HIGHLAND_STAG]:
		roster.append(for_archetype(archetype_id as BeastArchetype))
	return roster


## Lookup by Bestiary variant id, or null if not a canonical Shackled Beast.
static func for_variant(id: StringName) -> ShackledBeastResource:
	for archetype_id: int in ARCHETYPE_VARIANT_IDS:
		if ARCHETYPE_VARIANT_IDS[archetype_id] == id:
			return for_archetype(archetype_id as BeastArchetype)
	return null
