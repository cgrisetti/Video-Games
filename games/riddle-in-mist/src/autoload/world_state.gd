extends Node

## Authoritative M0+M1 runtime state registry (DifficultyConfig, Accessibility, Monotonic Knowledge, Inventory, Domain Progression).

const DEFAULT_DIFFICULTY_PATH: String = "res://data/difficulty/wayfarer.tres"
const MAX_PINNED_SONGS: int = 4

var active_domain_id: StringName = &"m0_greybox_hill"
var difficulty_config: DifficultyConfig = null
var logged_clue_ids: Array[StringName] = []

## M0 Mandatory Accessibility Toggles (SPEC.md §2.1)
var invert_y: bool = false
var toggle_sprint: bool = false
var toggle_gaze: bool = false
var toggle_instrument: bool = false

## M1 Mutable Player Progression & Save/Load Snapshots
var inventory: Dictionary[StringName, int] = {}
var equipped_belt_item_id: StringName = &""
var unlocked_motif_ids: Array[StringName] = []
var unlocked_recipe_ids: Array[StringName] = []
var mastered_recipe_ids: Array[StringName] = []
var bookmarked_clue_id: StringName = &""
var active_song_id: StringName = &""
var pinned_song_ids: Array[StringName] = []
var domain_resolved_flags: Dictionary[StringName, bool] = {}
var active_cairn_by_domain: Dictionary[StringName, StringName] = {}
var spent_rite_items_by_domain: Dictionary[StringName, Dictionary] = {}

var vitality_hits: int = 3
var is_chilled_soaked: bool = false
var is_at_hearth: bool = false
var is_in_hazard: bool = false
var player_position: Vector3 = Vector3.ZERO
var player_yaw_rad: float = 0.0


func _ready() -> void:
	_load_default_difficulty()
	if difficulty_config != null:
		vitality_hits = difficulty_config.max_vitality_hits


func _load_default_difficulty() -> void:
	if ResourceLoader.exists(DEFAULT_DIFFICULTY_PATH):
		var loaded: Resource = load(DEFAULT_DIFFICULTY_PATH)
		if loaded is DifficultyConfig:
			difficulty_config = loaded as DifficultyConfig
			return
	difficulty_config = DifficultyConfig.new()


func set_difficulty(config: DifficultyConfig) -> void:
	if config != null:
		difficulty_config = config


func set_difficulty_by_preset_id(preset_id: StringName) -> bool:
	if preset_id == &"":
		return false
	var path: String = "res://data/difficulty/%s.tres" % String(preset_id)
	if ResourceLoader.exists(path):
		var loaded: Resource = load(path)
		if loaded is DifficultyConfig:
			difficulty_config = loaded as DifficultyConfig
			return true
	return false


func log_clue(clue_id: StringName) -> bool:
	if clue_id == &"":
		return false
	if logged_clue_ids.has(clue_id):
		return false
	logged_clue_ids.append(clue_id)
	EventBus.gaze_clue_logged.emit(clue_id)
	return true


func has_clue(clue_id: StringName) -> bool:
	return logged_clue_ids.has(clue_id)


func add_item(item_id: StringName, count: int = 1) -> int:
	if item_id == &"":
		return 0
	var current: int = get_item_count(item_id)
	if count <= 0:
		return current
	var new_count: int = current + count
	inventory[item_id] = new_count
	EventBus.inventory_changed.emit(item_id, new_count)
	return new_count


func consume_item(item_id: StringName, count: int = 1) -> bool:
	if item_id == &"" or count <= 0:
		return false
	var current: int = get_item_count(item_id)
	if current < count:
		return false
	var remaining: int = current - count
	if remaining == 0:
		var _erased: bool = inventory.erase(item_id)
	else:
		inventory[item_id] = remaining
	EventBus.inventory_changed.emit(item_id, remaining)
	return true


func get_item_count(item_id: StringName) -> int:
	if item_id == &"" or not inventory.has(item_id):
		return 0
	return inventory[item_id]


func record_spent_rite_item(domain_id: StringName, item_id: StringName, count: int = 1) -> void:
	if domain_id == &"" or item_id == &"" or count <= 0:
		return
	var domain_delta: Dictionary = {}
	if spent_rite_items_by_domain.has(domain_id):
		domain_delta = spent_rite_items_by_domain[domain_id]
	var prev_count: int = _dict_int(domain_delta, item_id, 0)
	domain_delta[item_id] = prev_count + count
	spent_rite_items_by_domain[domain_id] = domain_delta


func refund_spent_rite_items(domain_id: StringName) -> Dictionary:
	var refunded: Dictionary = {}
	if domain_id == &"" or not spent_rite_items_by_domain.has(domain_id):
		return refunded
	var domain_delta: Dictionary = spent_rite_items_by_domain[domain_id]
	var _erased: bool = spent_rite_items_by_domain.erase(domain_id)
	for raw_key: Variant in domain_delta.keys():
		var item_id: StringName = StringName(str(raw_key))
		var count: int = _dict_int(domain_delta, raw_key, 0)
		if item_id != &"" and count > 0:
			var _new_total: int = add_item(item_id, count)
			refunded[item_id] = count
	return refunded


func unlock_motif(motif_id: StringName) -> bool:
	if motif_id == &"" or unlocked_motif_ids.has(motif_id):
		return false
	unlocked_motif_ids.append(motif_id)
	if pinned_song_ids.size() < MAX_PINNED_SONGS and not pinned_song_ids.has(motif_id):
		pinned_song_ids.append(motif_id)
		if active_song_id == &"":
			active_song_id = motif_id
		EventBus.active_song_changed.emit(active_song_id)
	return true


func has_motif(motif_id: StringName) -> bool:
	return unlocked_motif_ids.has(motif_id)


func unlock_recipe(recipe_id: StringName) -> bool:
	if recipe_id == &"" or unlocked_recipe_ids.has(recipe_id):
		return false
	unlocked_recipe_ids.append(recipe_id)
	return true


func has_recipe(recipe_id: StringName) -> bool:
	return unlocked_recipe_ids.has(recipe_id)


func mark_recipe_mastered(recipe_id: StringName) -> bool:
	if recipe_id == &"":
		return false
	var _unlocked: bool = unlock_recipe(recipe_id)
	if mastered_recipe_ids.has(recipe_id):
		return false
	mastered_recipe_ids.append(recipe_id)
	EventBus.recipe_mastered.emit(recipe_id)
	return true


func is_recipe_mastered(recipe_id: StringName) -> bool:
	return mastered_recipe_ids.has(recipe_id)


func set_belt_tool(item_id: StringName) -> void:
	if equipped_belt_item_id == item_id:
		return
	equipped_belt_item_id = item_id
	EventBus.belt_tool_changed.emit(item_id)


func set_bookmarked_clue(clue_id: StringName) -> void:
	if bookmarked_clue_id == clue_id:
		return
	bookmarked_clue_id = clue_id
	EventBus.folio_bookmark_changed.emit(clue_id)


func set_active_song(motif_id: StringName) -> void:
	var deck_changed: bool = false
	if motif_id != &"" and not pinned_song_ids.has(motif_id):
		if pinned_song_ids.size() >= MAX_PINNED_SONGS:
			var replace_idx: int = 0
			for i: int in range(pinned_song_ids.size()):
				if pinned_song_ids[i] != active_song_id:
					replace_idx = i
					break
			pinned_song_ids.remove_at(replace_idx)
		pinned_song_ids.append(motif_id)
		deck_changed = true
	if active_song_id == motif_id and not deck_changed:
		return
	active_song_id = motif_id
	EventBus.active_song_changed.emit(motif_id)


func pin_song(motif_id: StringName) -> bool:
	if motif_id == &"" or pinned_song_ids.has(motif_id):
		return false
	if pinned_song_ids.size() >= MAX_PINNED_SONGS:
		return false
	pinned_song_ids.append(motif_id)
	if active_song_id == &"":
		active_song_id = motif_id
	EventBus.active_song_changed.emit(active_song_id)
	return true


func unpin_song(motif_id: StringName) -> bool:
	if motif_id == &"" or not pinned_song_ids.has(motif_id):
		return false
	if pinned_song_ids.size() <= 1:
		return false
	pinned_song_ids.erase(motif_id)
	if active_song_id == motif_id:
		active_song_id = pinned_song_ids[0]
	EventBus.active_song_changed.emit(active_song_id)
	return true


func toggle_pinned_song(motif_id: StringName) -> bool:
	if motif_id == &"":
		return false
	if pinned_song_ids.has(motif_id):
		return unpin_song(motif_id)
	if pinned_song_ids.size() >= MAX_PINNED_SONGS:
		return false
	pinned_song_ids.append(motif_id)
	active_song_id = motif_id
	EventBus.active_song_changed.emit(active_song_id)
	return true


func is_song_pinned(motif_id: StringName) -> bool:
	return motif_id != &"" and pinned_song_ids.has(motif_id)


func get_pinned_songs() -> Array[StringName]:
	return pinned_song_ids.duplicate()


func set_at_hearth(at_hearth: bool) -> void:
	is_at_hearth = at_hearth


func set_in_hazard(in_hazard: bool) -> void:
	is_in_hazard = in_hazard


func restore_full_vitality() -> void:
	var max_hits: int = difficulty_config.max_vitality_hits if difficulty_config != null else 3
	vitality_hits = max_hits
	EventBus.vitality_changed.emit(vitality_hits, max_hits)


func mark_domain_resolved(domain_id: StringName, resolved: bool = true) -> void:
	if domain_id == &"":
		return
	domain_resolved_flags[domain_id] = resolved


func is_domain_resolved(domain_id: StringName) -> bool:
	if domain_id == &"" or not domain_resolved_flags.has(domain_id):
		return false
	return domain_resolved_flags[domain_id]


func set_active_cairn(domain_id: StringName, cairn_id: StringName) -> void:
	if domain_id == &"" or cairn_id == &"":
		return
	active_cairn_by_domain[domain_id] = cairn_id


func get_active_cairn(domain_id: StringName) -> StringName:
	if domain_id == &"" or not active_cairn_by_domain.has(domain_id):
		return &""
	return active_cairn_by_domain[domain_id]


func set_chilled_soaked(chilled: bool) -> void:
	is_chilled_soaked = chilled
	EventBus.chilled_soaked_changed.emit(chilled)


func set_accessibility_toggle(setting_name: StringName, enabled: bool) -> void:
	match setting_name:
		&"invert_y":
			invert_y = enabled
		&"toggle_sprint":
			toggle_sprint = enabled
		&"toggle_gaze":
			toggle_gaze = enabled
		&"toggle_instrument":
			toggle_instrument = enabled
		_:
			return
	EventBus.accessibility_changed.emit(setting_name, enabled)


func reset_for_test() -> void:
	active_domain_id = &"m0_greybox_hill"
	logged_clue_ids.clear()
	invert_y = false
	toggle_sprint = false
	toggle_gaze = false
	toggle_instrument = false
	inventory.clear()
	equipped_belt_item_id = &""
	unlocked_motif_ids.clear()
	unlocked_recipe_ids.clear()
	mastered_recipe_ids.clear()
	bookmarked_clue_id = &""
	active_song_id = &""
	pinned_song_ids.clear()
	domain_resolved_flags.clear()
	active_cairn_by_domain.clear()
	spent_rite_items_by_domain.clear()
	is_chilled_soaked = false
	is_at_hearth = false
	is_in_hazard = false
	player_position = Vector3.ZERO
	player_yaw_rad = 0.0
	_load_default_difficulty()
	if difficulty_config != null:
		vitality_hits = difficulty_config.max_vitality_hits
	else:
		vitality_hits = 3


func _dict_int(dict: Dictionary, key: Variant, fallback: int) -> int:
	if not dict.has(key):
		return fallback
	var v: Variant = dict[key]
	if v is int:
		var iv: int = v
		return iv
	if v is float:
		var fv: float = v
		return int(roundf(fv))
	return fallback
