extends Node

## 4-Tier Versioned JSON Persistence & 3-Scope Transactional Threshold Recovery (ADR-012, ADR-014).
## Tier 1: Manual Saves (manual_<slot>.json)
## Tier 2: Auto-Milestone Saves (milestone_<id>.json)
## Tier 3: Rolling 3-Slot Dry-Ground Breadcrumb Ring (breadcrumb_0..2.json)
## Tier 4: Active Threshold Snapshot (threshold_active.json)

const SCHEMA_VERSION: int = 1
const MAX_BREADCRUMB_SLOTS: int = 3
const MAX_BREADCRUMB_SLOPE_DEG: float = 15.0

var save_root_dir: String = "user://saves"
var _next_breadcrumb_slot: int = 0
var _last_threshold_domain_id: StringName = &""
var _last_threshold_cairn_id: StringName = &""


func reset_for_test(root_dir: String = "user://saves") -> void:
	save_root_dir = root_dir
	_next_breadcrumb_slot = 0
	_last_threshold_domain_id = &""
	_last_threshold_cairn_id = &""


func get_next_breadcrumb_slot() -> int:
	return _next_breadcrumb_slot


func get_manual_save_path(slot_id: String) -> String:
	return "%s/manual_%s.json" % [save_root_dir, _sanitize_id(slot_id)]


func get_milestone_save_path(milestone_id: String) -> String:
	return "%s/milestone_%s.json" % [save_root_dir, _sanitize_id(milestone_id)]


func get_breadcrumb_save_path(slot_index: int) -> String:
	var clamped_idx: int = clampi(slot_index, 0, MAX_BREADCRUMB_SLOTS - 1)
	return "%s/breadcrumb_%d.json" % [save_root_dir, clamped_idx]


func get_threshold_save_path() -> String:
	return "%s/threshold_active.json" % save_root_dir


## Tier 1 — Manual Save (rejected when is_locked == true, e.g., active death/transition lock)
func save_manual(slot_id: String, player_pos: Vector3, yaw_rad: float, is_locked: bool = false) -> bool:
	if is_locked:
		return false
	var clean_slot: String = _sanitize_id(slot_id)
	if clean_slot.is_empty():
		return false
	WorldState.player_position = player_pos
	WorldState.player_yaw_rad = yaw_rad
	var payload: Dictionary = serialize_state_to_dict(&"manual")
	var written: bool = _write_json_file(get_manual_save_path(clean_slot), payload)
	if written:
		EventBus.save_completed.emit(&"manual", clean_slot)
	return written


func load_manual(slot_id: String) -> Dictionary:
	var clean_slot: String = _sanitize_id(slot_id)
	if clean_slot.is_empty():
		return {}
	return load_save_file(get_manual_save_path(clean_slot))


## Tier 2 — Auto-Milestone Save
func save_milestone(milestone_id: String, player_pos: Vector3, yaw_rad: float) -> bool:
	var clean_id: String = _sanitize_id(milestone_id)
	if clean_id.is_empty():
		return false
	WorldState.player_position = player_pos
	WorldState.player_yaw_rad = yaw_rad
	var payload: Dictionary = serialize_state_to_dict(&"milestone")
	var written: bool = _write_json_file(get_milestone_save_path(clean_id), payload)
	if written:
		EventBus.save_completed.emit(&"milestone", clean_id)
	return written


func load_milestone(milestone_id: String) -> Dictionary:
	var clean_id: String = _sanitize_id(milestone_id)
	if clean_id.is_empty():
		return {}
	return load_save_file(get_milestone_save_path(clean_id))


## Tier 3 — Rolling 3-Slot Dry-Ground Breadcrumb Ring
func can_write_breadcrumb(
	is_on_floor: bool,
	surface_profile: SurfaceProfile,
	slope_deg: float,
	is_in_active_hazard: bool,
	is_submerged: bool
) -> bool:
	if not is_on_floor:
		return false
	if surface_profile == null:
		return false
	if not surface_profile.allow_breadcrumb_save or surface_profile.is_lethal_hazard:
		return false
	if slope_deg < 0.0 or slope_deg > MAX_BREADCRUMB_SLOPE_DEG:
		return false
	if is_in_active_hazard or is_submerged:
		return false
	return true


func try_write_breadcrumb(
	player_pos: Vector3,
	yaw_rad: float,
	is_on_floor: bool,
	surface_profile: SurfaceProfile,
	slope_deg: float,
	is_in_active_hazard: bool,
	is_submerged: bool
) -> bool:
	if not can_write_breadcrumb(is_on_floor, surface_profile, slope_deg, is_in_active_hazard, is_submerged):
		return false
	WorldState.player_position = player_pos
	WorldState.player_yaw_rad = yaw_rad
	var slot_idx: int = _next_breadcrumb_slot
	var payload: Dictionary = serialize_state_to_dict(&"breadcrumb")
	var written: bool = _write_json_file(get_breadcrumb_save_path(slot_idx), payload)
	if written:
		_next_breadcrumb_slot = (slot_idx + 1) % MAX_BREADCRUMB_SLOTS
		EventBus.save_completed.emit(&"breadcrumb", "breadcrumb_%d" % slot_idx)
	return written


func load_breadcrumb(slot_index: int) -> Dictionary:
	if slot_index < 0 or slot_index >= MAX_BREADCRUMB_SLOTS:
		return {}
	return load_save_file(get_breadcrumb_save_path(slot_index))


## Tier 4 — Active Threshold Snapshot
func stamp_threshold_cairn(domain_id: StringName, cairn_id: StringName) -> bool:
	if domain_id == &"" or cairn_id == &"":
		return false
	WorldState.active_domain_id = domain_id
	WorldState.set_active_cairn(domain_id, cairn_id)
	_last_threshold_domain_id = domain_id
	_last_threshold_cairn_id = cairn_id
	var payload: Dictionary = serialize_state_to_dict(&"threshold", domain_id)
	var written: bool = _write_json_file(get_threshold_save_path(), payload)
	if written:
		EventBus.save_completed.emit(&"threshold", String(cairn_id))
	return written


func load_threshold_snapshot() -> Dictionary:
	return load_save_file(get_threshold_save_path())


## 3-Scope Transactional Threshold Recovery (ADR-012)
func execute_threshold_recovery(domain_id: StringName, failure_clue_id: StringName) -> Dictionary:
	# Scope 1 (PlayerKnowledge — Strictly Monotonic): record failure clue FIRST; never roll back knowledge.
	var failure_clue_newly_logged: bool = false
	if failure_clue_id != &"":
		failure_clue_newly_logged = WorldState.log_clue(failure_clue_id)

	# Scope 2 (RiteInventoryDelta — Atomic Refund): refund spent rite items for this domain and clear delta.
	var refunded_items: Dictionary = WorldState.refund_spent_rite_items(domain_id)

	# Scope 3 (DomainEncounterState — Atomic Reset Signal + Persistence):
	var cairn_id: StringName = WorldState.get_active_cairn(domain_id)
	if cairn_id == &"" and _last_threshold_domain_id == domain_id:
		cairn_id = _last_threshold_cairn_id

	WorldState.set_chilled_soaked(true)
	if WorldState.difficulty_config != null:
		WorldState.vitality_hits = WorldState.difficulty_config.max_vitality_hits
	else:
		WorldState.vitality_hits = 3

	_last_threshold_domain_id = domain_id
	if cairn_id != &"":
		_last_threshold_cairn_id = cairn_id

	var payload: Dictionary = serialize_state_to_dict(&"threshold", domain_id)
	var persisted: bool = _write_json_file(get_threshold_save_path(), payload)
	if persisted:
		EventBus.save_completed.emit(&"threshold", String(cairn_id))

	EventBus.threshold_recovery_executed.emit(domain_id, cairn_id, failure_clue_id)

	var summary: Dictionary = {
		"domain_id": domain_id,
		"cairn_id": cairn_id,
		"failure_clue_id": failure_clue_id,
		"failure_clue_newly_logged": failure_clue_newly_logged,
		"refunded_items": refunded_items,
		"is_chilled_soaked": WorldState.is_chilled_soaked,
		"persisted": persisted,
	}
	return summary


func serialize_state_to_dict(save_tier: StringName = &"manual", threshold_domain_override: StringName = &"") -> Dictionary:
	var preset_str: String = "wayfarer"
	if WorldState.difficulty_config != null and WorldState.difficulty_config.preset_id != &"":
		preset_str = String(WorldState.difficulty_config.preset_id)

	var inv_dict: Dictionary = {}
	for item_id: StringName in WorldState.inventory.keys():
		inv_dict[String(item_id)] = WorldState.inventory[item_id]

	var logged_clues_arr: Array[String] = _string_names_to_strings(WorldState.logged_clue_ids)
	var motifs_arr: Array[String] = _string_names_to_strings(WorldState.unlocked_motif_ids)
	var pinned_songs_arr: Array[String] = _string_names_to_strings(WorldState.pinned_song_ids)
	var recipes_arr: Array[String] = _string_names_to_strings(WorldState.unlocked_recipe_ids)
	var mastered_arr: Array[String] = _string_names_to_strings(WorldState.mastered_recipe_ids)

	var domain_keys: Array[StringName] = []
	for dom_id: StringName in WorldState.domain_resolved_flags.keys():
		if not domain_keys.has(dom_id):
			domain_keys.append(dom_id)
	for dom_id: StringName in WorldState.active_cairn_by_domain.keys():
		if not domain_keys.has(dom_id):
			domain_keys.append(dom_id)

	var domain_states_dict: Dictionary = {}
	for dom_id: StringName in domain_keys:
		domain_states_dict[String(dom_id)] = {
			"is_resolved": WorldState.is_domain_resolved(dom_id),
			"active_cairn_id": String(WorldState.get_active_cairn(dom_id)),
		}

	var snap_domain: StringName = threshold_domain_override
	if snap_domain == &"":
		snap_domain = _last_threshold_domain_id if _last_threshold_domain_id != &"" else WorldState.active_domain_id
	var snap_cairn: StringName = WorldState.get_active_cairn(snap_domain)
	if snap_cairn == &"" and snap_domain == _last_threshold_domain_id:
		snap_cairn = _last_threshold_cairn_id

	var snap_spent: Dictionary = {}
	if WorldState.spent_rite_items_by_domain.has(snap_domain):
		var snap_delta: Dictionary = WorldState.spent_rite_items_by_domain[snap_domain]
		for raw_item_key: Variant in snap_delta.keys():
			snap_spent[str(raw_item_key)] = _to_int(snap_delta[raw_item_key], 0)

	var all_spent_by_domain: Dictionary = {}
	for dom_id: StringName in WorldState.spent_rite_items_by_domain.keys():
		var dom_delta: Dictionary = WorldState.spent_rite_items_by_domain[dom_id]
		var serialized_delta: Dictionary = {}
		for raw_item_key: Variant in dom_delta.keys():
			serialized_delta[str(raw_item_key)] = _to_int(dom_delta[raw_item_key], 0)
		all_spent_by_domain[String(dom_id)] = serialized_delta

	var pos: Vector3 = WorldState.player_position
	var timestamp_utc: String = Time.get_datetime_string_from_system(true, false) + "Z"

	var state_dict: Dictionary = {
		"schema_version": SCHEMA_VERSION,
		"save_tier": String(save_tier),
		"timestamp_utc": timestamp_utc,
		"difficulty_preset": preset_str,
		"active_domain_id": String(WorldState.active_domain_id),
		"player_transform": {
			"pos": [pos.x, pos.y, pos.z],
			"yaw_rad": WorldState.player_yaw_rad,
		},
		"player_state": {
			"vitality_hits": WorldState.vitality_hits,
			"is_chilled_soaked": WorldState.is_chilled_soaked,
			"equipped_belt_item_id": String(WorldState.equipped_belt_item_id),
			"inventory": inv_dict,
		},
		"player_knowledge": {
			"logged_clue_ids": logged_clues_arr,
			"unlocked_motif_ids": motifs_arr,
			"pinned_song_ids": pinned_songs_arr,
			"unlocked_recipe_ids": recipes_arr,
			"mastered_recipe_ids": mastered_arr,
			"bookmarked_clue_id": String(WorldState.bookmarked_clue_id),
			"active_song_id": String(WorldState.active_song_id),
		},
		"domain_states": domain_states_dict,
		"threshold_snapshot": {
			"domain_id": String(snap_domain),
			"cairn_id": String(snap_cairn),
			"spent_rite_items": snap_spent,
			"spent_rite_items_by_domain": all_spent_by_domain,
		},
	}
	return state_dict


func apply_state_dict(data: Dictionary) -> bool:
	if not _is_supported_schema_version(data):
		return false

	var preset_str: String = _get_string(data, "difficulty_preset", "wayfarer")
	var _loaded_diff: bool = WorldState.set_difficulty_by_preset_id(StringName(preset_str))

	var domain_str: String = _get_string(data, "active_domain_id", "m0_greybox_hill")
	WorldState.active_domain_id = StringName(domain_str)

	# Player transform
	var transform_dict: Dictionary = _get_dict(data, "player_transform")
	var pos_arr: Array = _get_array(transform_dict, "pos")
	if pos_arr.size() >= 3:
		WorldState.player_position = Vector3(
			_to_float(pos_arr[0], 0.0),
			_to_float(pos_arr[1], 0.0),
			_to_float(pos_arr[2], 0.0)
		)
	else:
		WorldState.player_position = Vector3.ZERO
	WorldState.player_yaw_rad = _get_float(transform_dict, "yaw_rad", 0.0)

	# Player state
	var pstate: Dictionary = _get_dict(data, "player_state")
	var default_hits: int = WorldState.difficulty_config.max_vitality_hits if WorldState.difficulty_config != null else 3
	WorldState.vitality_hits = _get_int(pstate, "vitality_hits", default_hits)
	WorldState.is_chilled_soaked = _get_bool(pstate, "is_chilled_soaked", false)
	WorldState.equipped_belt_item_id = StringName(_get_string(pstate, "equipped_belt_item_id", ""))

	WorldState.inventory.clear()
	var inv_raw: Dictionary = _get_dict(pstate, "inventory")
	for raw_item_key: Variant in inv_raw.keys():
		var item_name: StringName = StringName(str(raw_item_key))
		var item_count: int = _to_int(inv_raw[raw_item_key], 0)
		if item_name != &"" and item_count > 0:
			WorldState.inventory[item_name] = item_count

	# Player knowledge
	var knowledge: Dictionary = _get_dict(data, "player_knowledge")
	WorldState.logged_clue_ids = _array_to_string_names(_get_array(knowledge, "logged_clue_ids"))
	WorldState.unlocked_motif_ids = _array_to_string_names(_get_array(knowledge, "unlocked_motif_ids"))
	WorldState.unlocked_recipe_ids = _array_to_string_names(_get_array(knowledge, "unlocked_recipe_ids"))
	WorldState.mastered_recipe_ids = _array_to_string_names(_get_array(knowledge, "mastered_recipe_ids"))
	WorldState.bookmarked_clue_id = StringName(_get_string(knowledge, "bookmarked_clue_id", ""))
	WorldState.active_song_id = StringName(_get_string(knowledge, "active_song_id", ""))

	# ADR-017: Restore up-to-4 pinned Active Songs with backward-compatible fallback for older v1 saves
	var restored_pinned: Array[StringName] = []
	if knowledge.has("pinned_song_ids"):
		var raw_pinned: Array[StringName] = _array_to_string_names(_get_array(knowledge, "pinned_song_ids"))
		for pid: StringName in raw_pinned:
			if restored_pinned.size() >= WorldState.MAX_PINNED_SONGS:
				break
			restored_pinned.append(pid)
	else:
		for mid: StringName in WorldState.unlocked_motif_ids:
			if restored_pinned.size() >= WorldState.MAX_PINNED_SONGS:
				break
			restored_pinned.append(mid)
	if WorldState.active_song_id != &"" and not restored_pinned.has(WorldState.active_song_id):
		if restored_pinned.size() >= WorldState.MAX_PINNED_SONGS:
			restored_pinned[restored_pinned.size() - 1] = WorldState.active_song_id
		else:
			restored_pinned.append(WorldState.active_song_id)
	elif WorldState.active_song_id == &"" and not restored_pinned.is_empty():
		WorldState.active_song_id = restored_pinned[0]
	WorldState.pinned_song_ids = restored_pinned

	# Domain states
	WorldState.domain_resolved_flags.clear()
	WorldState.active_cairn_by_domain.clear()
	var domain_states: Dictionary = _get_dict(data, "domain_states")
	for raw_dom_key: Variant in domain_states.keys():
		var dom_id: StringName = StringName(str(raw_dom_key))
		var raw_entry: Variant = domain_states[raw_dom_key]
		if dom_id != &"" and raw_entry is Dictionary:
			var entry_dict: Dictionary = raw_entry
			WorldState.domain_resolved_flags[dom_id] = _get_bool(entry_dict, "is_resolved", false)
			var cairn_str: String = _get_string(entry_dict, "active_cairn_id", "")
			if not cairn_str.is_empty():
				WorldState.active_cairn_by_domain[dom_id] = StringName(cairn_str)

	# Threshold snapshot & spent rite deltas
	WorldState.spent_rite_items_by_domain.clear()
	var thresh: Dictionary = _get_dict(data, "threshold_snapshot")
	var snap_dom_str: String = _get_string(thresh, "domain_id", "")
	var snap_cairn_str: String = _get_string(thresh, "cairn_id", "")
	_last_threshold_domain_id = StringName(snap_dom_str)
	_last_threshold_cairn_id = StringName(snap_cairn_str)
	if _last_threshold_domain_id != &"" and _last_threshold_cairn_id != &"":
		WorldState.active_cairn_by_domain[_last_threshold_domain_id] = _last_threshold_cairn_id

	var all_spent: Dictionary = _get_dict(thresh, "spent_rite_items_by_domain")
	if not all_spent.is_empty():
		for raw_dom_key: Variant in all_spent.keys():
			var dom_id: StringName = StringName(str(raw_dom_key))
			var raw_delta: Variant = all_spent[raw_dom_key]
			if dom_id != &"" and raw_delta is Dictionary:
				var raw_delta_dict: Dictionary = raw_delta
				var parsed_delta: Dictionary = _parse_int_item_dict(raw_delta_dict)
				if not parsed_delta.is_empty():
					WorldState.spent_rite_items_by_domain[dom_id] = parsed_delta
	elif _last_threshold_domain_id != &"":
		var single_spent: Dictionary = _get_dict(thresh, "spent_rite_items")
		var parsed_single: Dictionary = _parse_int_item_dict(single_spent)
		if not parsed_single.is_empty():
			WorldState.spent_rite_items_by_domain[_last_threshold_domain_id] = parsed_single

	return true


func load_save_file(file_path: String) -> Dictionary:
	if not FileAccess.file_exists(file_path):
		return {}
	var file: FileAccess = FileAccess.open(file_path, FileAccess.READ)
	if file == null:
		return {}
	var raw_text: String = file.get_as_text()
	file.close()
	var parser: JSON = JSON.new()
	var parse_err: Error = parser.parse(raw_text)
	if parse_err != OK:
		return {}
	var parsed: Variant = parser.data
	if not (parsed is Dictionary):
		return {}
	var parsed_dict: Dictionary = parsed
	if not apply_state_dict(parsed_dict):
		return {}
	return parsed_dict


func _write_json_file(file_path: String, payload: Dictionary) -> bool:
	var abs_dir: String = ProjectSettings.globalize_path(save_root_dir)
	var dir_err: Error = DirAccess.make_dir_recursive_absolute(abs_dir)
	if dir_err != OK and dir_err != ERR_ALREADY_EXISTS:
		return false
	var file: FileAccess = FileAccess.open(file_path, FileAccess.WRITE)
	if file == null:
		return false
	var json_text: String = JSON.stringify(payload, "\t")
	file.store_string(json_text)
	file.close()
	return true


func _is_supported_schema_version(data: Dictionary) -> bool:
	if not data.has("schema_version"):
		return false
	var raw_ver: Variant = data["schema_version"]
	if raw_ver is int:
		var iv: int = raw_ver
		return iv == SCHEMA_VERSION
	if raw_ver is float:
		var fv: float = raw_ver
		return fv == float(SCHEMA_VERSION)
	return false


func _sanitize_id(raw_id: String) -> String:
	var trimmed: String = raw_id.strip_edges()
	var cleaned: String = ""
	for i: int in range(trimmed.length()):
		var ch: String = trimmed.substr(i, 1)
		if (ch >= "a" and ch <= "z") or (ch >= "A" and ch <= "Z") or (ch >= "0" and ch <= "9") or ch == "_" or ch == "-":
			cleaned += ch
	return cleaned


func _string_names_to_strings(items: Array[StringName]) -> Array[String]:
	var result: Array[String] = []
	for item: StringName in items:
		result.append(String(item))
	return result


func _array_to_string_names(raw_items: Array) -> Array[StringName]:
	var result: Array[StringName] = []
	for item: Variant in raw_items:
		var sn: StringName = StringName(str(item))
		if sn != &"" and not result.has(sn):
			result.append(sn)
	return result


func _parse_int_item_dict(raw_dict: Dictionary) -> Dictionary:
	var out: Dictionary = {}
	for raw_key: Variant in raw_dict.keys():
		var item_id: StringName = StringName(str(raw_key))
		var count: int = _to_int(raw_dict[raw_key], 0)
		if item_id != &"" and count > 0:
			out[item_id] = count
	return out


func _get_dict(source: Dictionary, key: String) -> Dictionary:
	if not source.has(key):
		return {}
	var raw: Variant = source[key]
	if raw is Dictionary:
		var d: Dictionary = raw
		return d
	return {}


func _get_array(source: Dictionary, key: String) -> Array:
	if not source.has(key):
		return []
	var raw: Variant = source[key]
	if raw is Array:
		var a: Array = raw
		return a
	return []


func _get_string(source: Dictionary, key: String, fallback: String) -> String:
	if not source.has(key):
		return fallback
	var raw: Variant = source[key]
	if raw is String:
		var s: String = raw
		return s
	return fallback


func _get_bool(source: Dictionary, key: String, fallback: bool) -> bool:
	if not source.has(key):
		return fallback
	var raw: Variant = source[key]
	if raw is bool:
		var b: bool = raw
		return b
	return fallback


func _get_int(source: Dictionary, key: String, fallback: int) -> int:
	if not source.has(key):
		return fallback
	return _to_int(source[key], fallback)


func _get_float(source: Dictionary, key: String, fallback: float) -> float:
	if not source.has(key):
		return fallback
	return _to_float(source[key], fallback)


func _to_int(raw: Variant, fallback: int) -> int:
	if raw is int:
		var iv: int = raw
		return iv
	if raw is float:
		var fv: float = raw
		return int(roundf(fv))
	return fallback


func _to_float(raw: Variant, fallback: float) -> float:
	if raw is float:
		var fv: float = raw
		return fv
	if raw is int:
		var iv: int = raw
		return float(iv)
	return fallback
