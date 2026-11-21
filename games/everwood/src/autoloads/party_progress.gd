## The party's progress (autoload "Progress"): the Chimes earned on raids (07 GDD
## §1.2) and the upgrades bought with them at Bramble-Bridge's Chime-Shrine, the
## Scribe Card binder (collected copies, by copy key), each class's last kit, Calling and
## Seal-and-Tuck hand, and the victories that set the Grimoire level, all saved between sessions
## in user://everwood_progress.cfg. Everything is ids and numbers, so the file
## (or a JSON or SQLite store later) never holds game data, only references.
##
## The party's trail level and XP live here too (the Trail of the Four Signs,
## 11_COMBAT_ONBOARDING_AND_FEEL_GDD.md §5.2): mobs, co-op gates and bosses pay
## XP, and each milestone level grants every Fellowship new gear and cards.
##
## Sign-Flow (14_SIGN_FLOW_AND_GRIMOIRE_UX_GDD.md) keeps two things here too: how
## often the party has seen each boss's Glimmer-Spot open (the windows tighten
## and the HUD rhyme goes quiet as the family learns them), and what the
## Reed-Light Scribery sells: Action-Leaves and Place-Cards for Chimes, and the
## Gilding Press's finer finishes.
##
## The whole party shares one pouch and one set of upgrades, like a family
## purse: every player's base stats grow together. The host owns it: other
## peers are shown the host's copy while they're connected and never save it,
## and leaving the host brings their own back.
class_name PartyProgress
extends Node

signal progress_changed
## A card copy joined the binder (on the host, which awards cards).
signal card_awarded(copy_key: StringName)
## The party reached a new trail level, on every peer (the host then grants its milestone).
signal trail_level_reached(level: int)
## A Fellowship's hero reached a new Character Level (25 GDD §2), on every peer.
signal character_level_reached(class_id: StringName, level: int)

const SAVE_PATH: String = "user://everwood_progress.cfg"
## Command line: --save=PATH plays from another save file (tests and demos use
## one, so they never touch the family's real progress).
const SAVE_ARG: String = "--save="
const MAX_HEALTH: StringName = &"max_health"
const STAMINA_REGEN: StringName = &"stamina_regen"
## What the Chime-Shrine sells, in menu order.
const UPGRADES: Array[StringName] = [MAX_HEALTH, STAMINA_REGEN]
## Each level adds this share of the class's own value (+10%).
const UPGRADE_STEP: float = 0.1
const MAX_UPGRADE_LEVEL: int = 5
## Level n costs this many Chimes times n: 4, 8, 12, 16, 20.
const UPGRADE_BASE_COST: int = 4
## Rubbings that draft a missing Plain Ink card at the Scribe Desk (25 GDD R3).
const DRAFT_RUBBINGS: int = 3
## XP a calmed foe, a co-op gate and a boss pay the party (11 GDD §5.2). Calms
## during a quest count toward that quest's own XP (QuestManager tops the party
## up to the quest's cumulative XP when it is handed in), so the quests carry
## the curve and the calms only colour it in [tuning in 04_BALANCE].
const XP_PER_MOB: int = 35
const XP_PER_GATE: int = 80
const XP_PER_BOSS: int = 200
## Total XP for each level, Level 1 first: the Narrative & Design Bible's
## Bounded Vertical Spine (§2, §5's Master Quest Ledger; the Creative
## Director's call of 2026-11-09). Act I's five quests climb Embershore from
## Level 1 to 6 (400 / 900 / 1,600 / 2,500 / 3,800), Act II's spokes to 13
## (24,800), and Act III's Three Shore Trials reach Level 14 (27,650).
const LEVEL_XP: Array[int] = [0, 400, 900, 1600, 2500, 3800, 5400, 7400, 9800, 12600,
	16000, 20000, 24800, 27650]
## The Bible's XP ceiling: Q14, the Naming of the Shadow, caps the spine here (Level 14 stays).
const XP_CEILING: int = 30500
## The curve before 2026-11-09 (Level 1 to 20). A save written on it carries no [trail] curve
## tag, and load_save moves its heroes onto the spine at the level they had reached (capped at 14).
const OLD_LEVEL_XP: Array[int] = [0, 70, 105, 230, 320, 560, 700, 800, 850, 1050,
	1300, 1600, 1950, 2350, 2800, 3300, 3850, 4450, 5100, 5800]
## The save's [trail] curve tag for XP counted on LEVEL_XP.
const CURVE_TAG: String = "bible14"
## Current Youth Tale save schema version; pre-overhaul legacy saves without this tag are deprecated on default boot.
const YOUTH_TALE_VERSION: int = 2
## The Bramble-Bridge trail's own top: its milestones stop here, and the older
## checks' full kit stands the party here (apply_full_endgame_kit_for_testing).
const TRAIL_TOP_LEVEL: int = 10
## The top Character Level (the Bible's 14-level spine; it was 20 before 2026-11-09).
const MAX_CHARACTER_LEVEL: int = 14
## The two pieces the Forge promotes: the weapon with its offhand, and the armour.
const PIECE_WEAPON: StringName = &"weapon"
const PIECE_ARMOR: StringName = &"armor"
## What a promotion costs in Chimes, by the tier it reaches (index 1 to 7) [CD: the Google Doc gives no costs].
const PROMOTE_CHIME_COST: Array[int] = [0, 0, 0, 0, 0, 0, 0, 0]

## The live autoload node (see NetworkManager.current for why).
static var current: PartyProgress

var chimes: int = 0
## Upgrade id -> levels bought.
var levels: Dictionary[StringName, int] = {}
## Card copy key ("rising_drive:shiny_foil") -> copies collected.
var collection: Dictionary[StringName, int] = {}
## Cairnsman wins; each one raises the Grimoire a level (LoadoutComposer).
var victories: int = 0
## The party's trail XP (trail_level reads the level from it).
var xp: int = 0
## Class id -> that Fellowship's own XP (character_level reads the hero's level
## from it). Each seated hero earns what the party earns, so heroes played apart
## drift apart: a sibling's fresh Fellowship starts at Level 1 (25 GDD §2).
var hero_xp: Dictionary[StringName, int] = {}
## Class id -> the material tier (1 to 7) each piece has been promoted to at the
## Forge (25 GDD §2): PIECE_WEAPON is the weapon and its offhand, PIECE_ARMOR the armour.
var promoted_tiers: Dictionary[StringName, Dictionary] = {}
## Tests only (apply_full_endgame_kit_for_testing): new seats wear the classic
## full kits. Survives load_save, so a test that reloads its save keeps it.
var endgame_kits_for_testing: bool = false
## Class id -> the kit (EquipmentLoadoutResource.to_dict) its players last wore.
var kits: Dictionary[StringName, Dictionary] = {}
## Class id -> the Secondary Calling id its players last chose (&"swift_foot").
var callings: Dictionary[StringName, StringName] = {}
## Class id -> the Seal-and-Tuck hand its players last chose at the Binder's stamping bench
## (PlayerLoadoutResource.to_network_dict: Strings and ints).
var seal_hands: Dictionary[StringName, Dictionary] = {}
## Encounter id -> Glimmer-Spot openings the party has seen (14 GDD §3, N_seen).
var pattern_seen: Dictionary[StringName, int] = {}
## Copy key -> Ink-Binding Marks (25 GDD R3): earned by calming foes while the card is
## worn, or by feeding it a spare copy; at ScribeCardResource.MARKS_TO_PRESS it is Ready to Press.
var ink_marks: Dictionary[StringName, int] = {}
## Copy key -> who pressed it ("pressed by P3"), the Scribe's Maker-Seal on the card.
var maker_seals: Dictionary[StringName, String] = {}
## Creature rubbings the party has gathered: three draft a missing Plain Ink card at the Scribe Desk.
var rubbings: int = 0
## The Caldera Isles' eight world-state booleans as bits (CalderaWorldState.FLAGS order).
var caldera_flags: int = 0
## Reveal id -> the hero classes (as strings) that have seen it (docs/27 §7: the Doverslap reveal plays once per player per save).
var reveals_seen: Dictionary[StringName, PackedStringArray] = {}
## The quest ledger (QuestManager, docs/29): quest id -> {"state": QuestManager.QuestState,
## "step": the step under way, "count": its progress}. Plain Strings and ints, saved and shared.
var quest_log: Dictionary = {}
## What the quests have opened (QuestManager unlock ids: "Card_CalmingSeal", "DualActiveSealSlot" ...).
var unlocks: PackedStringArray = PackedStringArray()
## Quest items the party carries, by id ("Item_LivingCiderResin" -> 9, "Relic_BronzeCarillonTongue" -> 1).
var items: Dictionary = {}
## Every Stag Hunt the party has played (QuestManager.record_stag_hunt): the branch it took and its payoffs.
var stag_hunts: Array[Dictionary] = []
## Map quadrants permanently defogged by un-boggarted Crag-Hawk scouts (StewardshipZone id).
var revealed_quadrants: Array[StringName] = []
## The playtest switcher (PlaytestSwitcher, K2) is in use: nothing more is saved this session.
var playtest: bool = false
## While playtesting, the trail level and Grimoire level the switcher chose (0: the party's own).
var playtest_level: int = 0
var playtest_grimoire: int = 0
## The host rolls chest cards with this (the smoke test seeds it).
var drop_rng: RandomNumberGenerator = RandomNumberGenerator.new()
## The host rolls the expedition's finds (the Wayfarer's Chest) with this, so they never shift the boss's drops.
var trail_rng: RandomNumberGenerator = RandomNumberGenerator.new()
## Where progress is saved (the smoke test points this at its own file).
var save_path: String = SAVE_PATH
## The tale's hero, named on the title screen's New Game (docs/22; "" for a save from before names).
var hero_name: String = ""
## The opening film (docs/31), per character: each Fellowship's hero in this tale who has seen
## it (class id -> true). Saved as [heroes] prologue_seen. A tale written before the film has no
## such key and counts every hero as having seen it; a new tale starts with it empty.
var prologue_seen: Dictionary[StringName, bool] = {}
## Whether this tale keeps that ledger (false: an older tale, or no save file at all).
var prologue_ledger: bool = false
## Whether the tale's hero is the boy or the girl youth (docs/26 §7; HeroAppearanceResource.YOUTH_BOY / _GIRL).
var hero_style: StringName = HeroAppearanceResource.YOUTH_BOY
## When this tale was begun and last saved (Unix seconds; 0 when unknown).
var created_unix: int = 0
var last_played_unix: int = 0

## True on a client while it shows the host's progress instead of its own.
var _showing_host: bool = false


func _enter_tree() -> void:
	current = self


func _exit_tree() -> void:
	if current == self:
		current = null


func _ready() -> void:
	for arg: String in OS.get_cmdline_user_args():
		if arg.begins_with(SAVE_ARG):
			save_path = arg.trim_prefix(SAVE_ARG)
	if save_path == SAVE_PATH and FileAccess.file_exists(SAVE_PATH):
		var probe: ConfigFile = ConfigFile.new()
		if probe.load(SAVE_PATH) == OK and int(probe.get_value("hero", "youth_tale_version", 0)) < YOUTH_TALE_VERSION:
			DirAccess.remove_absolute(ProjectSettings.globalize_path(SAVE_PATH))
	load_save()
	multiplayer.peer_connected.connect(_on_peer_connected)
	NetworkManager.current.status_changed.connect(_on_status_changed)


# --- Upgrades -------------------------------------------------------------

static func upgrade_name(id: StringName) -> String:
	match id:
		MAX_HEALTH:
			return "Max Health"
		STAMINA_REGEN:
			return "Breath Recovery"
	return String(id)


static func upgrade_blurb(id: StringName) -> String:
	match id:
		MAX_HEALTH:
			return "+%d%% health for the whole party" % roundi(UPGRADE_STEP * 100.0)
		STAMINA_REGEN:
			return "+%d%% faster stamina for the whole party" % roundi(UPGRADE_STEP * 100.0)
	return ""


func level_of(id: StringName) -> int:
	return levels.get(id, 0)


func is_maxed(id: StringName) -> bool:
	return level_of(id) >= MAX_UPGRADE_LEVEL


## Chimes the next level costs.
func cost_of(id: StringName) -> int:
	return UPGRADE_BASE_COST * (level_of(id) + 1)


func can_buy(id: StringName) -> bool:
	return UPGRADES.has(id) and not is_maxed(id) and chimes >= cost_of(id)


func multiplier(id: StringName) -> float:
	return 1.0 + UPGRADE_STEP * level_of(id)


## Scales a player's stats by the party's upgrades; `base` holds the class's own numbers.
func apply_upgrades(stats: CharacterStatsResource, base: CharacterStatsResource) -> void:
	stats.max_health = base.max_health * multiplier(MAX_HEALTH)
	stats.stamina_regen_per_sec = base.stamina_regen_per_sec * multiplier(STAMINA_REGEN)


## Buys the next level of an upgrade. The host checks the price and applies it.
func request_purchase(id: StringName) -> void:
	if NetworkManager.current.is_host():
		_server_purchase(id)
	elif NetworkManager.current.is_online():
		_request_purchase.rpc_id(1, id)


func _server_purchase(id: StringName) -> bool:
	if not can_buy(id):
		return false
	chimes -= cost_of(id)
	levels[id] = level_of(id) + 1
	_commit()
	return true


@rpc("any_peer", "call_remote", "reliable")
func _request_purchase(id: StringName) -> void:
	if multiplayer.is_server():
		_server_purchase(id)


# --- Scribe Cards and the Grimoire ----------------------------------------

func grimoire_level() -> int:
	if playtest_grimoire > 0:
		return playtest_grimoire
	return LoadoutComposer.grimoire_level(victories)


## The playtest switcher's level and Grimoire for this session (nothing more is saved).
func start_playtest(level: int, grimoire: int) -> void:
	playtest = true
	playtest_level = maxi(1, level)
	playtest_grimoire = clampi(grimoire, 1, LoadoutComposer.MAX_GRIMOIRE_LEVEL)
	progress_changed.emit()


## Tests only: the party's own level and Grimoire again, and saving back on.
func end_playtest() -> void:
	playtest = false
	playtest_level = 0
	playtest_grimoire = 0
	progress_changed.emit()


func copies_of(copy_key: StringName) -> int:
	return collection.get(copy_key, 0)


## The kit a class's players last wore ({} if none was saved).
func kit_for(class_id: StringName) -> Dictionary:
	return kits.get(class_id, {})


## Host only: remembers a class's kit for its next seat (and next session).
func save_kit(class_id: StringName, kit: Dictionary) -> void:
	if not NetworkManager.current.is_host() or kits.get(class_id, {}) == kit:
		return
	kits[class_id] = kit.duplicate(true)
	_commit()


## The seal hand a class's players last chose at the stamping bench ({} if none was saved).
func seal_hand_for(class_id: StringName) -> Dictionary:
	return seal_hands.get(class_id, {})


## Host only: remembers a class's seal hand for its next seat (and next session), as
## PlayerLoadoutResource.to_network_dict keys alone. A playtest keeps it for the session only.
func save_seal_hand(class_id: StringName, hand: Dictionary) -> void:
	if not NetworkManager.current.is_host() or class_id == &"":
		return
	var plain: Dictionary = PlayerLoadoutResource.from_dict(hand).to_network_dict() if not hand.is_empty() else {}
	if seal_hands.get(class_id, {}) == plain:
		return
	if plain.is_empty():
		seal_hands.erase(class_id)
	else:
		seal_hands[class_id] = plain
	_commit()


## The Secondary Calling id a class's players last chose (&"" if none was saved).
func calling_for(class_id: StringName) -> StringName:
	return callings.get(class_id, &"")


## Host only: remembers a class's Calling for its next seat (and next session).
func save_calling(class_id: StringName, calling: StringName) -> void:
	if not NetworkManager.current.is_host() or callings.get(class_id, &"") == calling or calling == Callings.UNSWORN_ID:
		return
	callings[class_id] = calling
	_commit()


## Host only: a win over the Cairnsman.
func record_victory() -> void:
	if not NetworkManager.current.is_host():
		return
	victories += 1
	_commit()


## Host only: a card copy for the binder (a chest drop).
func award_card(copy_key: StringName) -> void:
	if not NetworkManager.current.is_host() or ArsenalCatalog.current.card(ScribeCardResource.copy_card_id(copy_key)) == null:
		return
	collection[copy_key] = copies_of(copy_key) + 1
	card_awarded.emit(copy_key)
	_commit()


# --- Glimmer-Spots (14 GDD §3) ----------------------------------------------

## Whether `who` (a hero class id) has seen a reveal this save.
func has_seen_reveal(reveal_id: StringName, who: StringName) -> bool:
	return reveals_seen.has(reveal_id) and reveals_seen[reveal_id].has(String(who))


## Remembers that `who` has seen a reveal, and saves.
func record_reveal(reveal_id: StringName, who: StringName) -> void:
	if has_seen_reveal(reveal_id, who):
		return
	if not reveals_seen.has(reveal_id):
		reveals_seen[reveal_id] = PackedStringArray()
	reveals_seen[reveal_id].append(String(who))
	save()


func pattern_seen_count(encounter_id: StringName) -> int:
	return pattern_seen.get(encounter_id, 0)


## Host only: one more sighting of a boss's Glimmer-Spot. Returns the count now.
func record_pattern_seen(encounter_id: StringName) -> int:
	if not NetworkManager.current.is_host() or encounter_id == &"":
		return pattern_seen_count(encounter_id)
	pattern_seen[encounter_id] = pattern_seen_count(encounter_id) + 1
	_commit()
	return pattern_seen[encounter_id]


# --- The Reed-Light Scribery (14 GDD §6) -------------------------------------

## Whether the party has a copy of a card in this finish (starters are free in Plain Vellum).
func owns_card(card_id: StringName, variant: int = ScribeCardResource.CardVariant.STANDARD) -> bool:
	return LoadoutComposer.owns(ScribeCardResource.copy_key(card_id, variant as ScribeCardResource.CardVariant), 1, collection)


## The finest finish the party owns of a card (-1 if it owns none).
func best_finish(card_id: StringName) -> int:
	for variant: int in range(ScribeCardResource.CardVariant.size() - 1, -1, -1):
		if owns_card(card_id, variant):
			return variant
	return -1


## Whether the Scribery sells this card: its Common Action-Leaves, the Place-Cards and the seal cards.
static func is_scribery_card(card_id: StringName) -> bool:
	var listed: ScribeCardResource = ArsenalCatalog.current.card(card_id)
	if listed == null:
		return false
	return listed.is_place_card() or listed.is_seal_card() or ArsenalCatalog.current.scribery_leaves().has(listed)


## Chimes for a fresh Plain Vellum copy (an Action-Leaf inscribed, a Place-Card charted).
func scribery_cost(card_id: StringName) -> int:
	var listed: ScribeCardResource = ArsenalCatalog.current.card(card_id)
	return listed.chime_cost if listed != null else 0


## A leaf can be inscribed again (a second copy for another socket); a place is charted once and
## frames every socket, and a seal card is made once and fits every slot of the hand.
func can_inscribe(card_id: StringName) -> bool:
	if not is_scribery_card(card_id) or chimes < scribery_cost(card_id):
		return false
	var listed: ScribeCardResource = ArsenalCatalog.current.card(card_id)
	return not ((listed.is_place_card() or listed.is_seal_card()) and owns_card(card_id))


## Buys a Plain Vellum copy at the Scribery. The host checks the price and applies it.
func request_inscribe(card_id: StringName) -> void:
	if NetworkManager.current.is_host():
		_server_inscribe(card_id)
	elif NetworkManager.current.is_online():
		_request_inscribe.rpc_id(1, card_id)


func _server_inscribe(card_id: StringName) -> bool:
	if not can_inscribe(card_id):
		return false
	chimes -= scribery_cost(card_id)
	var key: StringName = ScribeCardResource.copy_key(card_id, ScribeCardResource.CardVariant.STANDARD)
	collection[key] = copies_of(key) + 1
	card_awarded.emit(key)
	_commit()
	return true


@rpc("any_peer", "call_remote", "reliable")
func _request_inscribe(card_id: StringName) -> void:
	if multiplayer.is_server():
		_server_inscribe(card_id)


## The Gilding Press's price to raise a copy one finish (0 when it's already Star-Inked Vellum).
static func gilding_cost(copy_key: StringName) -> int:
	var next: int = ScribeCardResource.copy_variant(copy_key) + 1
	return ScribeCardResource.GILDING_COSTS[next] if next < ScribeCardResource.GILDING_COSTS.size() else 0


## The press finishes an owned card that is Ready to Press (25 GDD R3): Plain Ink to Gilded
## Leaf at 100 Ink-Binding Marks, Gilded Leaf to Star-Ink at 250.
func can_gild(copy_key: StringName) -> bool:
	var listed: ScribeCardResource = ArsenalCatalog.current.card(ScribeCardResource.copy_card_id(copy_key))
	if listed == null or not (listed.is_action_leaf() or listed.is_place_card() or listed.is_seal_card()):
		return false
	return ready_to_press(copy_key) and LoadoutComposer.owns(copy_key, 1, collection)


## A copy's Ink-Binding Marks.
func marks_of(copy_key: StringName) -> int:
	return ink_marks.get(copy_key, 0)


## The Marks a copy needs for its next finish (0 when it is already Star-Ink).
static func marks_needed(copy_key: StringName) -> int:
	var next: int = ScribeCardResource.copy_variant(copy_key) + 1
	return ScribeCardResource.MARKS_TO_PRESS[next] if next < ScribeCardResource.MARKS_TO_PRESS.size() else 0


## Whether a copy has its Marks for the next finish ("Ready to Press").
func ready_to_press(copy_key: StringName) -> bool:
	var needed: int = marks_needed(copy_key)
	return needed > 0 and marks_of(copy_key) >= needed


## Host only: Marks for every card a Fellowship's seated heroes wear (a calm while worn).
func award_ink_marks(class_id: StringName, worn_keys: Array[StringName], marks: int) -> void:
	if not NetworkManager.current.is_host() or marks <= 0:
		return
	for key: StringName in worn_keys:
		if key != &"" and marks_needed(key) > 0:
			ink_marks[key] = mini(marks_of(key) + marks, ScribeCardResource.MARKS_TO_PRESS.back())
	_commit()


## Feeds a spare copy into a card (+100 Marks). The party must hold two copies; one is used up.
func request_feed_spare(copy_key: StringName) -> void:
	if NetworkManager.current.is_host():
		_server_feed_spare(copy_key)
	elif NetworkManager.current.is_online():
		_request_feed_spare.rpc_id(1, copy_key)


func can_feed_spare(copy_key: StringName) -> bool:
	return copies_of(copy_key) >= 2 and marks_needed(copy_key) > 0


func _server_feed_spare(copy_key: StringName) -> bool:
	if not can_feed_spare(copy_key):
		return false
	collection[copy_key] = copies_of(copy_key) - 1
	ink_marks[copy_key] = mini(marks_of(copy_key) + ScribeCardResource.MARKS_PER_SPARE_COPY, ScribeCardResource.MARKS_TO_PRESS.back())
	_commit()
	return true


@rpc("any_peer", "call_remote", "reliable")
func _request_feed_spare(copy_key: StringName) -> void:
	if multiplayer.is_server():
		_server_feed_spare(copy_key)


## Host only: a calmed foe leaves a rubbing for the party's satchel.
func add_rubbing() -> void:
	if not NetworkManager.current.is_host():
		return
	rubbings += 1
	_commit()


## The chance a calmed foe leaves a deck card, by its Ink-Drop refill (1 a calm foe, 2 a rare, 3 a Great-Boggart).
const DECK_FIND_CHANCE: Array[float] = [0.0, 0.2, 0.6, 1.0]
## The deck finds' own dice (never drop_rng, so the boss chest's seeded drops stay as they were).
var deck_rng: RandomNumberGenerator = RandomNumberGenerator.new()


## Host: a calmed foe may leave an Ink Card Deck card (25 GDD §7) of the isle's Sign that the party
## hasn't found yet: Plain Ink, into the binder, and every screen shows the card. Returns the copy key, or &"".
func roll_deck_find(scribe_sign: int, refill: int) -> StringName:
	if not NetworkManager.current.is_host():
		return &""
	var missing: Array[ScribeCardResource] = []
	for card: ScribeCardResource in ArsenalCatalog.current.ink_deck():
		if not card.starter and best_finish(card.card_id) < 0 and (scribe_sign == ScribeSignResource.Sign.NONE or card.scribe_sign == scribe_sign):
			missing.append(card)
	if missing.is_empty() or deck_rng.randf() >= DECK_FIND_CHANCE[clampi(refill, 0, DECK_FIND_CHANCE.size() - 1)]:
		return &""
	var found: ScribeCardResource = missing[deck_rng.randi_range(0, missing.size() - 1)]
	award_card(found.card_id)
	return found.card_id


## Three rubbings draft a missing Plain Ink copy of a card at the Scribe Desk (one the party has none of).
func can_draft(card_id: StringName) -> bool:
	var listed: ScribeCardResource = ArsenalCatalog.current.card(card_id)
	return rubbings >= DRAFT_RUBBINGS and listed != null and listed.is_lead() and best_finish(card_id) < 0


func request_draft(card_id: StringName) -> void:
	if NetworkManager.current.is_host():
		_server_draft(card_id)
	elif NetworkManager.current.is_online():
		_request_draft.rpc_id(1, card_id)


func _server_draft(card_id: StringName) -> bool:
	if not can_draft(card_id):
		return false
	rubbings -= DRAFT_RUBBINGS
	var key: StringName = ScribeCardResource.copy_key(card_id, ScribeCardResource.CardVariant.STANDARD)
	collection[key] = copies_of(key) + 1
	card_awarded.emit(key)
	_commit()
	return true


@rpc("any_peer", "call_remote", "reliable")
func _request_draft(card_id: StringName) -> void:
	if multiplayer.is_server():
		_server_draft(card_id)


## Presses a Ready copy of `copy_key` to its next finish: the copy becomes the finer one,
## carries its Marks on toward the next press, and wears the presser's Maker-Seal.
## Host checks and applies.
func request_gild(copy_key: StringName, pressed_by: String = "") -> void:
	if NetworkManager.current.is_host():
		_server_gild(copy_key, pressed_by)
	elif NetworkManager.current.is_online():
		_request_gild.rpc_id(1, copy_key, pressed_by)


func _server_gild(copy_key: StringName, pressed_by: String = "") -> bool:
	if not can_gild(copy_key):
		return false
	var finer: StringName = ScribeCardResource.copy_key(ScribeCardResource.copy_card_id(copy_key),
		(ScribeCardResource.copy_variant(copy_key) + 1) as ScribeCardResource.CardVariant)
	var listed: ScribeCardResource = ArsenalCatalog.current.card(ScribeCardResource.copy_card_id(copy_key))
	# A starter's free Plain Ink copy isn't in the binder to use up; any other copy turns into the finer one.
	var free_starter: bool = listed.starter and ScribeCardResource.copy_variant(copy_key) == ScribeCardResource.CardVariant.STANDARD
	if not free_starter:
		collection[copy_key] = maxi(0, copies_of(copy_key) - 1)
	collection[finer] = copies_of(finer) + 1
	ink_marks[finer] = marks_of(copy_key)
	ink_marks.erase(copy_key)
	if pressed_by != "":
		maker_seals[finer] = pressed_by
	card_awarded.emit(finer)
	_commit()
	return true


@rpc("any_peer", "call_remote", "reliable")
func _request_gild(copy_key: StringName, pressed_by: String = "") -> void:
	if multiplayer.is_server():
		_server_gild(copy_key, pressed_by)


# --- The trail (11 GDD §5) -------------------------------------------------

## The party's trail level, 1 to 10: it paces the Bramble-Bridge trail's
## milestones and the foes' badges. The hero's own hand, tiers and Calling read
## its Character Level instead (character_level, 1 to 14).
func trail_level() -> int:
	if playtest_level > 0:
		return mini(playtest_level, TRAIL_TOP_LEVEL)
	return mini(level_for_xp(xp), TRAIL_TOP_LEVEL)


static func level_for_xp(amount: int) -> int:
	var level: int = 1
	for index: int in LEVEL_XP.size():
		if amount >= LEVEL_XP[index]:
			level = index + 1
	return level


## XP still to earn before the next level (0 at Level 10).
func xp_to_next_level() -> int:
	var level: int = trail_level()
	return 0 if level >= TRAIL_TOP_LEVEL else LEVEL_XP[level] - xp


## The Secondary Callings open at Level 10; until then every hero is Unsworn.
func callings_unlocked() -> bool:
	return trail_level() >= ArsenalCatalog.CALLING_LEVEL


## A Fellowship's hero's Character Level, 1 to 14 (25 GDD §2, on the Bible's spine): what opens its
## hand's slots, the material tiers it may be promoted to, and its Calling. A
## playtest's chosen level stands in for every hero.
func character_level(class_id: StringName) -> int:
	if playtest_level > 0:
		return clampi(playtest_level, 1, MAX_CHARACTER_LEVEL)
	return level_for_xp(hero_xp.get(class_id, 0))


## XP the hero still needs for its next Character Level (0 at Level 14).
func character_xp_to_next(class_id: StringName) -> int:
	var level: int = character_level(class_id)
	return 0 if level >= MAX_CHARACTER_LEVEL else LEVEL_XP[level] - hero_xp.get(class_id, 0)


## Whether a Fellowship's hero may swear a Calling (Level 10).
func callings_unlocked_for(class_id: StringName) -> bool:
	return character_level(class_id) >= ArsenalCatalog.CALLING_LEVEL


## The material tier (1 to 7) a Fellowship's piece has been promoted to.
func promoted_tier(class_id: StringName, piece: StringName) -> int:
	var tiers: Dictionary = promoted_tiers.get(class_id, {})
	return clampi(int(tiers.get(piece, 1)), 1, EquipmentTierResource.TIER_COUNT)


## The highest tier a Fellowship's hero is old enough for (its level's band).
func tier_open_for(class_id: StringName) -> int:
	return ArsenalCatalog.current.tier_for_true_level(character_level(class_id)).tier_index


## The tier a piece may be promoted to next, or 0 when the hero's level hasn't opened it.
func next_promotion(class_id: StringName, piece: StringName) -> int:
	var now: int = promoted_tier(class_id, piece)
	return now + 1 if now < tier_open_for(class_id) else 0


## Why a piece can't be promoted ("" when it can): the next tier's level, or the Chimes.
func promotion_problem(class_id: StringName, piece: StringName) -> String:
	var now: int = promoted_tier(class_id, piece)
	if now >= EquipmentTierResource.TIER_COUNT:
		return "Already Star-Glass, the top of the ladder"
	var next_tier: EquipmentTierResource = ArsenalCatalog.current.tier_at(now + 1)
	if character_level(class_id) < next_tier.min_true_level:
		return "%s opens at Lv %d" % [next_tier.weapon_material_name, next_tier.min_true_level]
	if chimes < PROMOTE_CHIME_COST[now + 1]:
		return "Needs %d Chimes" % PROMOTE_CHIME_COST[now + 1]
	return ""


## Asks the host to promote a Fellowship's piece one tier at the Forge.
func request_promotion(class_id: StringName, piece: StringName) -> void:
	if NetworkManager.current.is_host():
		_server_promote(class_id, piece)
	else:
		_request_promote.rpc_id(1, String(class_id), String(piece))


## Host only: promotes the piece one tier if the hero's level allows it. True when it did.
func _server_promote(class_id: StringName, piece: StringName) -> bool:
	if promotion_problem(class_id, piece) != "":
		return false
	var reached: int = promoted_tier(class_id, piece) + 1
	chimes -= PROMOTE_CHIME_COST[reached]
	var tiers: Dictionary = promoted_tiers.get(class_id, {}).duplicate()
	tiers[piece] = reached
	promoted_tiers[class_id] = tiers
	_commit()
	return true


@rpc("any_peer", "call_remote", "reliable")
func _request_promote(class_id: String, piece: String) -> void:
	if multiplayer.is_server():
		_server_promote(StringName(class_id), StringName(piece))


## Steward Threat (the Google Doc's 1-40): Character Level plus the material rank
## of the weapon the hero wears (+0 at Orchard-Wood to +20 at Star-Glass). On the
## Bible's 14-level spine the top hero reads 34.
func steward_threat(class_id: StringName, weapon_rank: int) -> int:
	return clampi(character_level(class_id) + clampi(weapon_rank, 0, 20), 1, 40)


## The Fellowships seated as players right now (companions earn nothing for anyone).
static func seated_fellowships() -> Array[StringName]:
	var seated: Array[StringName] = []
	for member: PartyMember in NetworkManager.current.roster.values():
		if not member.companion and member.class_id != &"" and not seated.has(member.class_id):
			seated.append(member.class_id)
	return seated


## Host only: trail XP for the party (a mob, a gate, a boss). Each level it
## crosses is announced, so the level can grant its milestone.
func award_xp(amount: int) -> void:
	if not NetworkManager.current.is_host() or amount <= 0:
		return
	var before: int = trail_level()
	var heroes_before: Dictionary[StringName, int] = {}
	var hero_gained: bool = false
	for class_id: StringName in seated_fellowships():
		heroes_before[class_id] = character_level(class_id)
		var hero_total: int = mini(hero_xp.get(class_id, 0) + amount, XP_CEILING)
		hero_gained = hero_gained or hero_total != hero_xp.get(class_id, 0)
		hero_xp[class_id] = hero_total
	var gained: int = mini(xp + amount, XP_CEILING)
	if gained == xp and not hero_gained:
		return
	xp = gained
	_commit()
	for level: int in range(before + 1, trail_level() + 1):
		trail_level_reached.emit(level)
	for class_id: StringName in heroes_before:
		for level: int in range(heroes_before[class_id] + 1, character_level(class_id) + 1):
			character_level_reached.emit(class_id, level)


## The kit a fresh seat of this class wears at the party's trail level: the
## Level 1 kit with every milestone so far auto-slotted (ArsenalCatalog), or
## the classic full kit while apply_full_endgame_kit_for_testing is on.
func trail_kit(class_id: StringName) -> Dictionary:
	if endgame_kits_for_testing:
		return ClassLoadouts.starter_kit(class_id).to_dict()
	return ArsenalCatalog.current.trail_kit_for_role(ClassLoadouts.player_class(class_id).role, trail_level()).to_dict()


## Test helper (tools/smoke_test.gd): the party at Level 10, every Calling open,
## and every class in its classic full kit, as before the trail, so the older
## checks measure what they always measured. Never called by the game.
func apply_full_endgame_kit_for_testing() -> void:
	endgame_kits_for_testing = true
	xp = LEVEL_XP[TRAIL_TOP_LEVEL - 1]
	for class_id: StringName in ClassLoadouts.PLAYER_CLASSES:
		hero_xp[class_id] = xp
		var reached: int = tier_open_for(class_id)
		promoted_tiers[class_id] = {PIECE_WEAPON: reached, PIECE_ARMOR: reached}
	_commit()


# --- Earning --------------------------------------------------------------

## Adds Chimes to the party's pouch. Host only; other peers get the new total.
func award_chimes(amount: int) -> void:
	if not NetworkManager.current.is_host() or amount <= 0:
		return
	chimes += amount
	_commit()


## Permanently defogs a zone quadrant (awarded when an un-boggarted Crag-Hawk takes flight).
func reveal_quadrant(zone_id: StringName) -> void:
	if zone_id == &"" or revealed_quadrants.has(zone_id):
		return
	revealed_quadrants.append(zone_id)
	_commit()


## Whether `zone_id`'s quadrant has been permanently defogged by a scout.
func is_quadrant_revealed(zone_id: StringName) -> bool:
	return revealed_quadrants.has(zone_id)


# --- Saving ---------------------------------------------------------------

## Begins a new tale (the title screen's New Game): a fresh Level 1 party in a
## new save file at `path`, its hero named `hero`, written at once.
func begin_new_tale(path: String, hero: String, style: StringName = HeroAppearanceResource.YOUTH_BOY) -> Error:
	end_playtest()
	endgame_kits_for_testing = false
	use_save_file(path)
	hero_name = hero
	hero_style = style
	created_unix = int(Time.get_unix_time_from_system())
	# A new character: no hero of this tale has seen the opening film yet (docs/31).
	prologue_ledger = true
	prologue_seen.clear()
	var error: Error = save()
	progress_changed.emit()
	return error


## Switches to another save file and loads it.
func use_save_file(path: String) -> void:
	save_path = path
	load_save()


func load_save() -> void:
	_showing_host = false
	chimes = 0
	victories = 0
	xp = 0
	hero_xp.clear()
	promoted_tiers.clear()
	ink_marks.clear()
	maker_seals.clear()
	rubbings = 0
	levels.clear()
	collection.clear()
	kits.clear()
	callings.clear()
	seal_hands.clear()
	pattern_seen.clear()
	caldera_flags = 0
	reveals_seen.clear()
	quest_log = {}
	unlocks = PackedStringArray()
	items = {}
	stag_hunts.clear()
	revealed_quadrants.clear()
	hero_name = ""
	hero_style = HeroAppearanceResource.YOUTH_BOY
	created_unix = 0
	last_played_unix = 0
	prologue_seen.clear()
	prologue_ledger = false
	var file: ConfigFile = ConfigFile.new()
	if file.load(save_path) == OK:
		_read_prologue_seen(file)
		hero_name = str(file.get_value("hero", "name", ""))
		hero_style = HeroAppearanceResource.YOUTH_GIRL if str(file.get_value("hero", "style", "boy")) == "girl" else HeroAppearanceResource.YOUTH_BOY
		created_unix = maxi(0, int(file.get_value("hero", "created", 0)))
		last_played_unix = maxi(0, int(file.get_value("hero", "last_played", 0)))
		# Saves from before the Chimes were called Dojo Shards keep their pouch.
		chimes = maxi(0, int(file.get_value("party", "chimes", file.get_value("party", "shards", 0))))
		victories = maxi(0, int(file.get_value("party", "victories", 0)))
		# A save from before the trail: each Cairnsman win stands for an
		# expedition (Level 5 after one, Level 10 after two), so no gear is lost.
		var migrated: int = [0, LEVEL_XP[4], LEVEL_XP[9]][mini(victories, 2)]
		# XP counted on the old 20-level curve moves onto the spine at the level it had reached.
		var old_curve: bool = file.has_section_key("trail", "xp") and str(file.get_value("trail", "curve", "")) != CURVE_TAG
		xp = clampi(int(file.get_value("trail", "xp", migrated)), 0, XP_CEILING)
		if old_curve:
			xp = xp_on_spine(xp)
		# A save from before per-hero levels: every Fellowship played the party's levels together.
		var saved_heroes: Dictionary = file.get_value("heroes", "xp", {}) as Dictionary
		if saved_heroes.is_empty():
			for class_id: StringName in ClassLoadouts.PLAYER_CLASSES:
				hero_xp[class_id] = xp
		else:
			_read_hero_xp(saved_heroes)
			if old_curve:
				for class_id: StringName in hero_xp:
					hero_xp[class_id] = xp_on_spine(hero_xp[class_id])
		# A save from before the Forge: every piece stands at the tier its hero's level reached.
		var saved_tiers: Dictionary = file.get_value("heroes", "tiers", {}) as Dictionary
		_read_promoted_tiers(saved_tiers)
		for class_id: StringName in ClassLoadouts.PLAYER_CLASSES:
			if not promoted_tiers.has(class_id):
				var reached: int = tier_open_for(class_id)
				promoted_tiers[class_id] = {PIECE_WEAPON: reached, PIECE_ARMOR: reached}
		for id: StringName in UPGRADES:
			levels[id] = clampi(int(file.get_value("upgrades", String(id), 0)), 0, MAX_UPGRADE_LEVEL)
		_read_collection(file.get_value("cards", "collection", {}) as Dictionary)
		var saved_kits: Dictionary = file.get_value("kits", "by_class", {}) as Dictionary
		for class_id: Variant in saved_kits:
			kits[StringName(str(class_id))] = saved_kits[class_id] as Dictionary
		var saved_hands: Dictionary = file.get_value("seal_hands", "by_class", {}) as Dictionary
		for class_id: Variant in saved_hands:
			var saved_hand: Variant = saved_hands[class_id]
			if saved_hand is Dictionary:
				seal_hands[StringName(str(class_id))] = PlayerLoadoutResource.from_dict(saved_hand as Dictionary).to_network_dict()
		var saved_callings: Dictionary = file.get_value("callings", "by_class", {}) as Dictionary
		for class_id: Variant in saved_callings:
			var saved: Variant = saved_callings[class_id]
			# A column number from the first Callings build reads back as its id.
			callings[StringName(str(class_id))] = Callings.id_of(int(saved)) if saved is int else StringName(str(saved))
		_read_pattern_seen(file.get_value("glimmer", "seen", {}) as Dictionary)
		_read_marks(file.get_value("cards", "marks", {}) as Dictionary, file.get_value("cards", "maker_seals", {}) as Dictionary)
		rubbings = maxi(0, int(file.get_value("cards", "rubbings", 0)))
		caldera_flags = maxi(0, int(file.get_value("caldera", "flags", 0)))
		reveals_seen.clear()
		var saved_reveals: Dictionary = file.get_value("caldera", "reveals", {}) as Dictionary
		for reveal_id: Variant in saved_reveals:
			reveals_seen[StringName(str(reveal_id))] = PackedStringArray(saved_reveals[reveal_id])
		var saved_quadrants: Variant = file.get_value("caldera", "revealed_quadrants", PackedStringArray())
		if saved_quadrants is PackedStringArray or saved_quadrants is Array:
			for qid: Variant in saved_quadrants:
				var qname: StringName = StringName(str(qid))
				if qname != &"" and not revealed_quadrants.has(qname):
					revealed_quadrants.append(qname)
		_read_quests(file.get_value("quests", "log", {}) as Dictionary, file.get_value("quests", "unlocks", PackedStringArray()),
			file.get_value("quests", "items", {}) as Dictionary, file.get_value("quests", "stag_hunts", []) as Array)
	progress_changed.emit()


## XP counted on the old 20-level curve, moved onto the spine: the same level (at most 14), with
## the same share of the way to the next one.
static func xp_on_spine(old_xp: int) -> int:
	var level: int = 1
	for index: int in OLD_LEVEL_XP.size():
		if old_xp >= OLD_LEVEL_XP[index]:
			level = index + 1
	if level >= MAX_CHARACTER_LEVEL:
		return LEVEL_XP[MAX_CHARACTER_LEVEL - 1]
	var share: float = 0.0
	if level < OLD_LEVEL_XP.size():
		share = float(old_xp - OLD_LEVEL_XP[level - 1]) / float(maxi(1, OLD_LEVEL_XP[level] - OLD_LEVEL_XP[level - 1]))
	return LEVEL_XP[level - 1] + int(floor(share * float(LEVEL_XP[level] - LEVEL_XP[level - 1])))


# --- The opening film (docs/31) ------------------------------------------------------------

## Whether `class_id`'s hero in this tale has seen the opening film (always, in a tale from before it).
func has_seen_prologue(class_id: StringName) -> bool:
	return not prologue_ledger or prologue_seen.get(class_id, false)


## The film finished or was skipped: these heroes have seen it, saved at once (host only; a
## playtest saves nothing). Quitting mid-film never gets here, so the film plays again next time.
func mark_prologue_seen(class_ids: Array[StringName]) -> void:
	if not prologue_ledger or (NetworkManager.current != null and not NetworkManager.current.is_host()):
		return
	var changed: bool = false
	for class_id: StringName in class_ids:
		if class_id != &"" and not prologue_seen.get(class_id, false):
			prologue_seen[class_id] = true
			changed = true
	if changed:
		_commit()


func _read_prologue_seen(file: ConfigFile) -> void:
	prologue_ledger = file.has_section_key("heroes", "prologue_seen")
	var saved: Variant = file.get_value("heroes", "prologue_seen", {})
	if not saved is Dictionary:
		return
	var seen: Dictionary = saved as Dictionary
	for class_id: Variant in seen:
		if bool(seen[class_id]):
			prologue_seen[StringName(str(class_id))] = true


func _plain_prologue_seen() -> Dictionary:
	var plain: Dictionary = {}
	for class_id: StringName in prologue_seen:
		plain[String(class_id)] = prologue_seen[class_id]
	return plain


# --- Quests (QuestManager keeps the rules; the ledger lives here, saved and shared) -----

func has_unlock(unlock_id: StringName) -> bool:
	return unlocks.has(String(unlock_id))


func item_count(item_id: StringName) -> int:
	return int(items.get(String(item_id), 0))


## Host only (QuestManager): saves the ledger and shares it with the other peers.
func commit_quests() -> void:
	if NetworkManager.current.is_host():
		_commit()


func _read_quests(ledger: Dictionary, opened: Variant, carried: Dictionary, hunts: Array) -> void:
	quest_log = {}
	for quest_id: Variant in ledger:
		var entry: Variant = ledger[quest_id]
		if entry is Dictionary:
			var plain: Dictionary = entry as Dictionary
			quest_log[String(quest_id)] = {"state": int(plain.get("state", 0)), "step": maxi(0, int(plain.get("step", 0))),
				"count": maxi(0, int(plain.get("count", 0)))}
	unlocks = PackedStringArray(opened) if opened is PackedStringArray or opened is Array else PackedStringArray()
	items = {}
	for item_id: Variant in carried:
		items[String(item_id)] = maxi(0, int(carried[item_id]))
	stag_hunts.clear()
	for hunt: Variant in hunts:
		if hunt is Dictionary:
			stag_hunts.append((hunt as Dictionary).duplicate())


func save() -> Error:
	# A playtest session (the switcher) never writes the family's save.
	if playtest:
		return OK
	var file: ConfigFile = ConfigFile.new()
	last_played_unix = int(Time.get_unix_time_from_system())
	if hero_name != "":
		file.set_value("hero", "name", hero_name)
	file.set_value("hero", "style", String(hero_style))
	file.set_value("hero", "youth_tale_version", YOUTH_TALE_VERSION)
	if created_unix > 0:
		file.set_value("hero", "created", created_unix)
	file.set_value("hero", "last_played", last_played_unix)
	file.set_value("party", "chimes", chimes)
	file.set_value("party", "victories", victories)
	file.set_value("trail", "xp", xp)
	file.set_value("trail", "curve", CURVE_TAG)
	file.set_value("heroes", "xp", _plain_hero_xp())
	file.set_value("heroes", "tiers", _plain_promoted_tiers())
	if prologue_ledger:
		file.set_value("heroes", "prologue_seen", _plain_prologue_seen())
	for id: StringName in UPGRADES:
		file.set_value("upgrades", String(id), level_of(id))
	file.set_value("cards", "collection", _plain_collection())
	file.set_value("cards", "marks", _plain_marks())
	file.set_value("cards", "maker_seals", _plain_maker_seals())
	file.set_value("cards", "rubbings", rubbings)
	var plain_kits: Dictionary = {}
	for class_id: StringName in kits:
		plain_kits[String(class_id)] = kits[class_id]
	file.set_value("kits", "by_class", plain_kits)
	var plain_callings: Dictionary = {}
	for class_id: StringName in callings:
		plain_callings[String(class_id)] = String(callings[class_id])
	file.set_value("callings", "by_class", plain_callings)
	var plain_hands: Dictionary = {}
	for class_id: StringName in seal_hands:
		plain_hands[String(class_id)] = seal_hands[class_id]
	file.set_value("seal_hands", "by_class", plain_hands)
	file.set_value("glimmer", "seen", _plain_pattern_seen())
	file.set_value("caldera", "flags", caldera_flags)
	var plain_reveals: Dictionary = {}
	for reveal_id: StringName in reveals_seen:
		plain_reveals[String(reveal_id)] = Array(reveals_seen[reveal_id])
	file.set_value("caldera", "reveals", plain_reveals)
	var plain_quadrants: PackedStringArray = PackedStringArray()
	for qid: StringName in revealed_quadrants:
		plain_quadrants.append(String(qid))
	file.set_value("caldera", "revealed_quadrants", plain_quadrants)
	file.set_value("quests", "log", quest_log)
	file.set_value("quests", "unlocks", unlocks)
	file.set_value("quests", "items", items)
	file.set_value("quests", "stag_hunts", stag_hunts)
	return file.save(save_path)


func _plain_marks() -> Dictionary:
	var plain: Dictionary = {}
	for key: StringName in ink_marks:
		plain[String(key)] = ink_marks[key]
	return plain


func _plain_maker_seals() -> Dictionary:
	var plain: Dictionary = {}
	for key: StringName in maker_seals:
		plain[String(key)] = maker_seals[key]
	return plain


func _read_marks(marks: Dictionary, seals: Dictionary) -> void:
	ink_marks.clear()
	maker_seals.clear()
	for key: Variant in marks:
		ink_marks[StringName(str(key))] = clampi(int(marks[key]), 0, ScribeCardResource.MARKS_TO_PRESS.back())
	for key: Variant in seals:
		maker_seals[StringName(str(key))] = str(seals[key])


func _plain_hero_xp() -> Dictionary:
	var plain: Dictionary = {}
	for class_id: StringName in hero_xp:
		plain[String(class_id)] = hero_xp[class_id]
	return plain


func _plain_promoted_tiers() -> Dictionary:
	var plain: Dictionary = {}
	for class_id: StringName in promoted_tiers:
		var tiers: Dictionary = promoted_tiers[class_id]
		plain[String(class_id)] = {"weapon": int(tiers.get(PIECE_WEAPON, 1)), "armor": int(tiers.get(PIECE_ARMOR, 1))}
	return plain


func _read_promoted_tiers(plain: Dictionary) -> void:
	promoted_tiers.clear()
	for class_id: Variant in plain:
		var saved: Variant = plain[class_id]
		if saved is Dictionary:
			var tiers: Dictionary = saved as Dictionary
			promoted_tiers[StringName(str(class_id))] = {
				PIECE_WEAPON: clampi(int(tiers.get("weapon", 1)), 1, EquipmentTierResource.TIER_COUNT),
				PIECE_ARMOR: clampi(int(tiers.get("armor", 1)), 1, EquipmentTierResource.TIER_COUNT)}


func _read_hero_xp(plain: Dictionary) -> void:
	hero_xp.clear()
	for class_id: Variant in plain:
		hero_xp[StringName(str(class_id))] = clampi(int(plain[class_id]), 0, XP_CEILING)


func _plain_pattern_seen() -> Dictionary:
	var plain: Dictionary = {}
	for id: StringName in pattern_seen:
		plain[String(id)] = pattern_seen[id]
	return plain


func _read_pattern_seen(plain: Dictionary) -> void:
	pattern_seen.clear()
	for id: Variant in plain:
		pattern_seen[StringName(str(id))] = maxi(0, int(plain[id]))


## The binder with plain String keys (for save files and RPCs).
func _plain_collection() -> Dictionary:
	var plain: Dictionary = {}
	for key: StringName in collection:
		plain[String(key)] = collection[key]
	return plain


## Reads a binder back, dropping copies of cards this build doesn't have.
func _read_collection(plain: Dictionary) -> void:
	collection.clear()
	for key: Variant in plain:
		var copy_key: StringName = StringName(str(key))
		if ArsenalCatalog.current.card(ScribeCardResource.copy_card_id(copy_key)) != null:
			collection[copy_key] = maxi(0, int(plain[key]))


## Saves (unless this is a copy of the host's), tells the game, and shares it.
func _commit() -> void:
	if not _showing_host:
		var error: Error = save()
		if error != OK:
			push_warning("PartyProgress: couldn't save %s (%s)" % [save_path, error_string(error)])
	progress_changed.emit()
	if NetworkManager.current.is_online() and NetworkManager.current.is_host():
		_receive_progress.rpc(_snapshot())


func _snapshot() -> Dictionary:
	var bought: Dictionary = {}
	for id: StringName in UPGRADES:
		bought[String(id)] = level_of(id)
	return {"chimes": chimes, "levels": bought, "victories": victories, "xp": xp, "hero_xp": _plain_hero_xp(), "tiers": _plain_promoted_tiers(), "marks": _plain_marks(), "maker_seals": _plain_maker_seals(),
		"rubbings": rubbings, "collection": _plain_collection(),
		"glimmer_seen": _plain_pattern_seen(), "quest_log": quest_log, "unlocks": unlocks, "items": items, "stag_hunts": stag_hunts}


# --- Network --------------------------------------------------------------

func _on_peer_connected(peer_id: int) -> void:
	if multiplayer.is_server():
		_receive_progress.rpc_id(peer_id, _snapshot())


@rpc("authority", "call_remote", "reliable")
func _receive_progress(data: Dictionary) -> void:
	# Levels crossed while we watch are celebrated; joining a party that's further along isn't.
	var level_before: int = trail_level() if _showing_host else LEVEL_XP.size()
	_showing_host = true
	chimes = int(data.get("chimes", 0))
	var bought: Dictionary = data.get("levels", {})
	for id: StringName in UPGRADES:
		levels[id] = clampi(int(bought.get(String(id), 0)), 0, MAX_UPGRADE_LEVEL)
	victories = maxi(0, int(data.get("victories", 0)))
	xp = clampi(int(data.get("xp", 0)), 0, XP_CEILING)
	_read_hero_xp(data.get("hero_xp", {}) as Dictionary)
	_read_quests(data.get("quest_log", {}) as Dictionary, data.get("unlocks", PackedStringArray()), data.get("items", {}) as Dictionary,
		data.get("stag_hunts", []) as Array)
	_read_promoted_tiers(data.get("tiers", {}) as Dictionary)
	_read_marks(data.get("marks", {}) as Dictionary, data.get("maker_seals", {}) as Dictionary)
	rubbings = maxi(0, int(data.get("rubbings", 0)))
	_read_collection(data.get("collection", {}) as Dictionary)
	_read_pattern_seen(data.get("glimmer_seen", {}) as Dictionary)
	progress_changed.emit()
	for level: int in range(level_before + 1, trail_level() + 1):
		trail_level_reached.emit(level)


func _on_status_changed(_text: String) -> void:
	# Back offline after visiting a host: show our own progress again.
	if _showing_host and not NetworkManager.current.is_online():
		load_save()
