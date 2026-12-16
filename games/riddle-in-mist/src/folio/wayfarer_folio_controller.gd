class_name WayfarerFolioController
extends CanvasLayer

## Post-fog foreground Wayfarer's Folio controller (layer = 20, ADR-009 & ADR-013).
## Hosts QuickBookmarkView, FullFolioSpreadView, and VellumNotificationStack, loads .tres
## content resources, and wires EventBus <-> WorldState cleanly without ever pausing the world.

const FOLIO_DIR_PATH: String = "res://data/folio"
const MOTIFS_DIR_PATH: String = "res://data/motifs"
const ROWAN_CORD_RECIPE_PATH: String = "res://data/craft/recipe_rowan_ash_cord.tres"
const FALLBACK_VIEWPORT_SIZE: Vector2 = Vector2(1280.0, 800.0)

const CANONICAL_FOLIO_ORDER: Array[StringName] = [
	&"clue_sheep_line",
	&"clue_star_water",
	&"clue_backwards_tracks",
	&"clue_pulled_under",
]

const CANONICAL_MOTIF_ORDER: Array[StringName] = [
	&"motif_loch_mor_calling",
	&"motif_loch_mor_unbinding",
]

var quick_bookmark: QuickBookmarkView = null
var full_spread: FullFolioSpreadView = null
var notification_stack: VellumNotificationStack = null

var folio_entries: Array[FolioEntry] = []
var motif_definitions: Array[MotifDefinition] = []
var belt_tool_recipe: HearthRecipe = null
var song_cycle_cue_count: int = 0

var _entries_by_id: Dictionary[StringName, FolioEntry] = {}
var _motifs_by_id: Dictionary[StringName, MotifDefinition] = {}
var _is_quick_open: bool = false
var _is_full_open: bool = false
var _is_parley_active: bool = false
var _is_craft_active: bool = false
var _connected_viewport: Viewport = null
var _harp_synth: AcousticHarpSynth = null
var _owned_harp_synth: AcousticHarpSynth = null


func _init() -> void:
	name = "WayfarerFolioController"
	layer = 20
	_ensure_children()


func _ready() -> void:
	layer = 20
	_ensure_children()
	_load_content_resources()

	full_spread.configure_content(folio_entries, motif_definitions, belt_tool_recipe)

	_is_quick_open = InputRouter.is_folio_quick_open
	_is_full_open = InputRouter.is_folio_full_open
	full_spread.visible = _is_full_open
	quick_bookmark.set_user_open(_is_quick_open)
	quick_bookmark.set_instrument_peeking(InputRouter.is_instrument_ready)
	quick_bookmark.set_spread_suppressed(_is_full_open)
	quick_bookmark.set_modal_suppressed(false)

	_connect_signals()
	apply_viewport_layout(_resolve_viewport_size())
	refresh_from_world_state()


func _exit_tree() -> void:
	_disconnect_signals()


func refresh_from_world_state() -> void:
	_ensure_children()
	var at_hearth: bool = WorldState.is_at_hearth
	var in_hazard: bool = WorldState.is_in_hazard

	full_spread.set_hearth_palette(at_hearth)
	full_spread.refresh_from_world_state()

	var active_motif: MotifDefinition = _resolve_active_motif()
	var bookmarked_entry: FolioEntry = _resolve_bookmarked_entry()
	var pinned_songs: Array[StringName] = WorldState.get_pinned_songs()
	var active_slot_idx: int = pinned_songs.find(WorldState.active_song_id)
	if active_slot_idx < 0 and active_motif != null:
		active_slot_idx = pinned_songs.find(active_motif.motif_id)

	quick_bookmark.set_hazard_tucked(in_hazard)
	quick_bookmark.set_song_deck_slots(pinned_songs.size(), active_slot_idx)
	quick_bookmark.apply_state(
		active_motif,
		bookmarked_entry,
		WorldState.equipped_belt_item_id,
		at_hearth,
		full_spread.is_fireside_plan_linked
	)
	notification_stack.set_hearth_palette(at_hearth)


func set_hazard_state(in_hazard: bool) -> void:
	WorldState.set_in_hazard(in_hazard)
	_ensure_children()
	quick_bookmark.set_hazard_tucked(in_hazard)


func set_hearth_state(at_hearth: bool) -> void:
	WorldState.set_at_hearth(at_hearth)
	_ensure_children()
	quick_bookmark.set_hearth_palette(at_hearth)
	full_spread.set_hearth_palette(at_hearth)
	notification_stack.set_hearth_palette(at_hearth)
	refresh_from_world_state()


func apply_viewport_layout(viewport_size: Vector2) -> void:
	var safe_size: Vector2 = viewport_size
	if safe_size.x <= 0.0 or safe_size.y <= 0.0:
		safe_size = FALLBACK_VIEWPORT_SIZE
	_ensure_children()
	quick_bookmark.apply_viewport_layout(safe_size)
	full_spread.apply_viewport_layout(safe_size)
	notification_stack.apply_viewport_layout(safe_size)


func get_all_displayed_texts() -> Array[String]:
	var all_texts: Array[String] = []
	if quick_bookmark != null:
		all_texts.append_array(quick_bookmark.get_displayed_texts())
	if full_spread != null:
		all_texts.append_array(full_spread.get_displayed_texts())
	if notification_stack != null:
		all_texts.append_array(notification_stack.get_displayed_texts())
	return all_texts


func set_harp_synth(synth: AcousticHarpSynth) -> void:
	_harp_synth = synth


func get_harp_synth() -> AcousticHarpSynth:
	return _resolve_harp_synth()


func cycle_active_song() -> StringName:
	_ensure_children()
	if _motifs_by_id.is_empty():
		_load_content_resources()
	var pinned: Array[StringName] = WorldState.get_pinned_songs()
	if pinned.size() < 2:
		return WorldState.active_song_id
	var current_idx: int = pinned.find(WorldState.active_song_id)
	var next_idx: int = (current_idx + 1) % pinned.size()
	var next_id: StringName = pinned[next_idx]
	WorldState.set_active_song(next_id)
	quick_bookmark.trigger_cycle_peek(QuickBookmarkView.CYCLE_PEEK_DURATION_SEC)
	_play_song_cycle_cue()
	return next_id


func _ensure_children() -> void:
	if quick_bookmark == null:
		quick_bookmark = QuickBookmarkView.new()
		add_child(quick_bookmark)
	if full_spread == null:
		full_spread = FullFolioSpreadView.new()
		add_child(full_spread)
	if notification_stack == null:
		notification_stack = VellumNotificationStack.new()
		add_child(notification_stack)


func _load_content_resources() -> void:
	folio_entries.clear()
	_entries_by_id.clear()
	var loaded_entries: Dictionary[StringName, FolioEntry] = {}
	for path: String in _list_tres_paths(FOLIO_DIR_PATH):
		var res: Resource = load(path)
		if res is FolioEntry:
			var entry: FolioEntry = res as FolioEntry
			if entry.entry_id != &"":
				loaded_entries[entry.entry_id] = entry

	for cid: StringName in CANONICAL_FOLIO_ORDER:
		if loaded_entries.has(cid):
			var e: FolioEntry = loaded_entries[cid]
			folio_entries.append(e)
			_entries_by_id[cid] = e
	for extra_id: StringName in loaded_entries.keys():
		if not _entries_by_id.has(extra_id):
			var extra_e: FolioEntry = loaded_entries[extra_id]
			folio_entries.append(extra_e)
			_entries_by_id[extra_id] = extra_e

	motif_definitions.clear()
	_motifs_by_id.clear()
	var loaded_motifs: Dictionary[StringName, MotifDefinition] = {}
	for path: String in _list_tres_paths(MOTIFS_DIR_PATH):
		var res: Resource = load(path)
		if res is MotifDefinition:
			var motif: MotifDefinition = res as MotifDefinition
			if motif.motif_id != &"":
				loaded_motifs[motif.motif_id] = motif

	for mid: StringName in CANONICAL_MOTIF_ORDER:
		if loaded_motifs.has(mid):
			var m: MotifDefinition = loaded_motifs[mid]
			motif_definitions.append(m)
			_motifs_by_id[mid] = m
	for extra_mid: StringName in loaded_motifs.keys():
		if not _motifs_by_id.has(extra_mid):
			var extra_m: MotifDefinition = loaded_motifs[extra_mid]
			motif_definitions.append(extra_m)
			_motifs_by_id[extra_mid] = extra_m

	belt_tool_recipe = null
	if ResourceLoader.exists(ROWAN_CORD_RECIPE_PATH):
		var recipe_res: Resource = load(ROWAN_CORD_RECIPE_PATH)
		if recipe_res is HearthRecipe:
			belt_tool_recipe = recipe_res as HearthRecipe


func _list_tres_paths(dir_path: String) -> Array[String]:
	var paths: Array[String] = []
	var dir: DirAccess = DirAccess.open(dir_path)
	if dir == null:
		return paths
	if dir.list_dir_begin() != OK:
		return paths
	var file_name: String = dir.get_next()
	while not file_name.is_empty():
		if not dir.current_is_dir() and file_name.ends_with(".tres"):
			paths.append(dir_path.path_join(file_name))
		file_name = dir.get_next()
	dir.list_dir_end()
	paths.sort()
	return paths


func _resolve_active_motif() -> MotifDefinition:
	if WorldState.active_song_id != &"" and _motifs_by_id.has(WorldState.active_song_id):
		return _motifs_by_id[WorldState.active_song_id]
	for pinned_id: StringName in WorldState.pinned_song_ids:
		if _motifs_by_id.has(pinned_id):
			return _motifs_by_id[pinned_id]
	for unlocked_id: StringName in WorldState.unlocked_motif_ids:
		if _motifs_by_id.has(unlocked_id):
			return _motifs_by_id[unlocked_id]
	return null


func _get_unlocked_motifs_ordered() -> Array[StringName]:
	var ordered: Array[StringName] = []
	for mid: StringName in CANONICAL_MOTIF_ORDER:
		if WorldState.has_motif(mid) and _motifs_by_id.has(mid) and not ordered.has(mid):
			ordered.append(mid)
	for extra_mid: StringName in _motifs_by_id.keys():
		if WorldState.has_motif(extra_mid) and not ordered.has(extra_mid):
			ordered.append(extra_mid)
	return ordered


func _resolve_harp_synth() -> AcousticHarpSynth:
	if _harp_synth != null and is_instance_valid(_harp_synth):
		return _harp_synth
	if _owned_harp_synth == null or not is_instance_valid(_owned_harp_synth):
		_owned_harp_synth = AcousticHarpSynth.new()
		_owned_harp_synth.name = "FolioCycleHarpSynth"
		add_child(_owned_harp_synth)
	return _owned_harp_synth


func _play_song_cycle_cue() -> void:
	var synth: AcousticHarpSynth = _resolve_harp_synth()
	if synth != null:
		synth.play_song_cycle_cue()
		song_cycle_cue_count += 1


func _resolve_bookmarked_entry() -> FolioEntry:
	if WorldState.bookmarked_clue_id != &"" and _entries_by_id.has(WorldState.bookmarked_clue_id):
		return _entries_by_id[WorldState.bookmarked_clue_id]
	var logged_count: int = WorldState.logged_clue_ids.size()
	var idx: int = logged_count - 1
	while idx >= 0:
		var logged_id: StringName = WorldState.logged_clue_ids[idx]
		if _entries_by_id.has(logged_id):
			return _entries_by_id[logged_id]
		idx -= 1
	return null


func _resolve_viewport_size() -> Vector2:
	var vp: Viewport = get_viewport()
	if vp == null:
		return FALLBACK_VIEWPORT_SIZE
	var rect_size: Vector2 = vp.get_visible_rect().size
	if rect_size.x <= 0.0 or rect_size.y <= 0.0:
		return FALLBACK_VIEWPORT_SIZE
	return rect_size


func _connect_signals() -> void:
	if not EventBus.folio_quick_toggled.is_connected(_on_folio_quick_toggled):
		var _e1: int = EventBus.folio_quick_toggled.connect(_on_folio_quick_toggled)
	if not EventBus.folio_full_toggled.is_connected(_on_folio_full_toggled):
		var _e2: int = EventBus.folio_full_toggled.connect(_on_folio_full_toggled)
	if not EventBus.folio_bookmark_changed.is_connected(_on_folio_bookmark_changed):
		var _e3: int = EventBus.folio_bookmark_changed.connect(_on_folio_bookmark_changed)
	if not EventBus.belt_tool_changed.is_connected(_on_belt_tool_changed):
		var _e4: int = EventBus.belt_tool_changed.connect(_on_belt_tool_changed)
	if not EventBus.active_song_changed.is_connected(_on_active_song_changed):
		var _e5: int = EventBus.active_song_changed.connect(_on_active_song_changed)
	if not EventBus.cycle_song_requested.is_connected(_on_cycle_song_requested):
		var _e17: int = EventBus.cycle_song_requested.connect(_on_cycle_song_requested)
	if not EventBus.motif_note_progress.is_connected(_on_motif_note_progress):
		var _e6: int = EventBus.motif_note_progress.connect(_on_motif_note_progress)
	if not EventBus.motif_matched.is_connected(_on_motif_matched):
		var _e7: int = EventBus.motif_matched.connect(_on_motif_matched)
	if not EventBus.motif_damped.is_connected(_on_motif_damped):
		var _e8: int = EventBus.motif_damped.connect(_on_motif_damped)
	if not EventBus.gaze_clue_logged.is_connected(_on_gaze_clue_logged):
		var _e9: int = EventBus.gaze_clue_logged.connect(_on_gaze_clue_logged)
	if not EventBus.instrument_ready_changed.is_connected(_on_instrument_ready_changed):
		var _e12: int = EventBus.instrument_ready_changed.connect(_on_instrument_ready_changed)
	if not EventBus.parley_started.is_connected(_on_parley_started):
		var _e13: int = EventBus.parley_started.connect(_on_parley_started)
	if not EventBus.parley_ended.is_connected(_on_parley_ended):
		var _e14: int = EventBus.parley_ended.connect(_on_parley_ended)
	if not EventBus.hearth_craft_started.is_connected(_on_hearth_craft_started):
		var _e15: int = EventBus.hearth_craft_started.connect(_on_hearth_craft_started)
	if not EventBus.hearth_craft_ended.is_connected(_on_hearth_craft_ended):
		var _e16: int = EventBus.hearth_craft_ended.connect(_on_hearth_craft_ended)
	if quick_bookmark != null and not quick_bookmark.full_folio_requested.is_connected(_on_quick_bookmark_clicked):
		var _e10: int = quick_bookmark.full_folio_requested.connect(_on_quick_bookmark_clicked)

	_connected_viewport = get_viewport()
	if _connected_viewport != null and not _connected_viewport.size_changed.is_connected(_on_viewport_size_changed):
		var _e11: int = _connected_viewport.size_changed.connect(_on_viewport_size_changed)


func _disconnect_signals() -> void:
	if EventBus.folio_quick_toggled.is_connected(_on_folio_quick_toggled):
		EventBus.folio_quick_toggled.disconnect(_on_folio_quick_toggled)
	if EventBus.folio_full_toggled.is_connected(_on_folio_full_toggled):
		EventBus.folio_full_toggled.disconnect(_on_folio_full_toggled)
	if EventBus.folio_bookmark_changed.is_connected(_on_folio_bookmark_changed):
		EventBus.folio_bookmark_changed.disconnect(_on_folio_bookmark_changed)
	if EventBus.belt_tool_changed.is_connected(_on_belt_tool_changed):
		EventBus.belt_tool_changed.disconnect(_on_belt_tool_changed)
	if EventBus.active_song_changed.is_connected(_on_active_song_changed):
		EventBus.active_song_changed.disconnect(_on_active_song_changed)
	if EventBus.cycle_song_requested.is_connected(_on_cycle_song_requested):
		EventBus.cycle_song_requested.disconnect(_on_cycle_song_requested)
	if EventBus.motif_note_progress.is_connected(_on_motif_note_progress):
		EventBus.motif_note_progress.disconnect(_on_motif_note_progress)
	if EventBus.motif_matched.is_connected(_on_motif_matched):
		EventBus.motif_matched.disconnect(_on_motif_matched)
	if EventBus.motif_damped.is_connected(_on_motif_damped):
		EventBus.motif_damped.disconnect(_on_motif_damped)
	if EventBus.gaze_clue_logged.is_connected(_on_gaze_clue_logged):
		EventBus.gaze_clue_logged.disconnect(_on_gaze_clue_logged)
	if EventBus.instrument_ready_changed.is_connected(_on_instrument_ready_changed):
		EventBus.instrument_ready_changed.disconnect(_on_instrument_ready_changed)
	if EventBus.parley_started.is_connected(_on_parley_started):
		EventBus.parley_started.disconnect(_on_parley_started)
	if EventBus.parley_ended.is_connected(_on_parley_ended):
		EventBus.parley_ended.disconnect(_on_parley_ended)
	if EventBus.hearth_craft_started.is_connected(_on_hearth_craft_started):
		EventBus.hearth_craft_started.disconnect(_on_hearth_craft_started)
	if EventBus.hearth_craft_ended.is_connected(_on_hearth_craft_ended):
		EventBus.hearth_craft_ended.disconnect(_on_hearth_craft_ended)
	if quick_bookmark != null and quick_bookmark.full_folio_requested.is_connected(_on_quick_bookmark_clicked):
		quick_bookmark.full_folio_requested.disconnect(_on_quick_bookmark_clicked)
	if _connected_viewport != null and _connected_viewport.size_changed.is_connected(_on_viewport_size_changed):
		_connected_viewport.size_changed.disconnect(_on_viewport_size_changed)
	_connected_viewport = null


func _on_viewport_size_changed() -> void:
	apply_viewport_layout(_resolve_viewport_size())


func _on_quick_bookmark_clicked() -> void:
	InputRouter.set_folio_full_open(true)


func _on_folio_quick_toggled(is_open: bool) -> void:
	_is_quick_open = is_open
	quick_bookmark.set_user_open(_is_quick_open)
	quick_bookmark.set_spread_suppressed(_is_full_open)
	refresh_from_world_state()


func _on_folio_full_toggled(is_open: bool) -> void:
	_is_full_open = is_open
	full_spread.visible = _is_full_open
	quick_bookmark.set_spread_suppressed(_is_full_open)
	refresh_from_world_state()


func _on_folio_bookmark_changed(_clue_id: StringName) -> void:
	refresh_from_world_state()


func _on_belt_tool_changed(_item_id: StringName) -> void:
	refresh_from_world_state()


func _on_active_song_changed(_motif_id: StringName) -> void:
	if quick_bookmark != null:
		quick_bookmark.set_matched_note_count(0)
	refresh_from_world_state()


func _on_cycle_song_requested() -> void:
	if _is_full_open or _is_parley_active or _is_craft_active:
		return
	var _next_song: StringName = cycle_active_song()


func _on_motif_note_progress(motif_id: StringName, matched_count: int, _total_count: int) -> void:
	var active: MotifDefinition = _resolve_active_motif()
	if active != null and active.motif_id == motif_id:
		quick_bookmark.set_matched_note_count(matched_count)


func _on_motif_matched(motif_id: StringName) -> void:
	var active: MotifDefinition = _resolve_active_motif()
	if active != null and active.motif_id == motif_id:
		quick_bookmark.set_matched_note_count(active.notes.size())
		quick_bookmark.trigger_song_matched_glow()


func _on_motif_damped(_direction_id: StringName, _is_hold: bool) -> void:
	if quick_bookmark != null:
		quick_bookmark.set_matched_note_count(0)


func _on_gaze_clue_logged(clue_id: StringName) -> void:
	if _entries_by_id.has(clue_id):
		var entry: FolioEntry = _entries_by_id[clue_id]
		full_spread.select_observation(clue_id)
		EventBus.folio_notification_requested.emit("Book Updated", entry.title)
	refresh_from_world_state()


func _on_instrument_ready_changed(is_ready: bool) -> void:
	if quick_bookmark != null:
		quick_bookmark.set_instrument_peeking(is_ready)


func _on_parley_started(_speaker_id: StringName) -> void:
	_is_parley_active = true
	_sync_modal_suppression()


func _on_parley_ended(_speaker_id: StringName) -> void:
	_is_parley_active = false
	_sync_modal_suppression()


func _on_hearth_craft_started(_recipe_id: StringName) -> void:
	_is_craft_active = true
	_sync_modal_suppression()


func _on_hearth_craft_ended(_recipe_id: StringName) -> void:
	_is_craft_active = false
	_sync_modal_suppression()


func _sync_modal_suppression() -> void:
	if quick_bookmark != null:
		quick_bookmark.set_modal_suppressed(_is_parley_active or _is_craft_active)
