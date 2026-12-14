extends GutTest

const BANNED_DEV_JARGON: Array[String] = [
	"Last Dry Cairn",
	"Amber Light",
	"Hearth Rite Ribbon",
]

const EXPECTED_MOTIF_PATHS: Array[String] = [
	"res://data/motifs/loch_mor_calling.tres",
	"res://data/motifs/loch_mor_unbinding.tres",
]

const EXPECTED_FOLIO_PATHS: Array[String] = [
	"res://data/folio/clue_sheep_line.tres",
	"res://data/folio/clue_star_water.tres",
	"res://data/folio/clue_backwards_tracks.tres",
	"res://data/folio/clue_pulled_under.tres",
]

const EXPECTED_INGREDIENT_PATHS: Array[String] = [
	"res://data/craft/ing_mutton_tallow.tres",
	"res://data/craft/ing_rowan_bark.tres",
	"res://data/craft/ing_bog_salt.tres",
	"res://data/craft/ing_braided_hemp.tres",
]

const EXPECTED_RECIPE_PATHS: Array[String] = [
	"res://data/craft/recipe_rowan_ash_cord.tres",
]

const EXPECTED_MYTH_PATHS: Array[String] = [
	"res://data/myths/kelpie_loch_mor.tres",
]


func _list_tres_files(dir_path: String) -> Array[String]:
	var results: Array[String] = []
	var dir: DirAccess = DirAccess.open(dir_path)
	assert_not_null(dir, "Expected content directory to exist: %s" % dir_path)
	if dir == null:
		return results
	var err: Error = dir.list_dir_begin()
	assert_eq(err, OK, "Failed to list directory: %s" % dir_path)
	var file_name: String = dir.get_next()
	while not file_name.is_empty():
		if not dir.current_is_dir() and file_name.ends_with(".tres"):
			results.append(dir_path.path_join(file_name))
		file_name = dir.get_next()
	dir.list_dir_end()
	results.sort()
	return results


func _assert_no_banned_jargon(text: String, context_label: String) -> void:
	var lowered: String = text.to_lower()
	for banned: String in BANNED_DEV_JARGON:
		assert_false(
			lowered.contains(banned.to_lower()),
			"Banned dev jargon '%s' leaked into player-facing text (%s): %s" % [banned, context_label, text]
		)


func test_motif_definition_is_valid_sequence_helper() -> void:
	var empty_motif: MotifDefinition = MotifDefinition.new()
	assert_false(empty_motif.is_valid_sequence(), "Empty motif must not be valid")

	var mismatched: MotifDefinition = MotifDefinition.new()
	mismatched.notes = [MotifDefinition.NoteDirection.NORTH, MotifDefinition.NoteDirection.EAST]
	mismatched.note_holds = [false]
	assert_false(mismatched.is_valid_sequence(), "Mismatched notes/note_holds must not be valid")

	var valid_motif: MotifDefinition = MotifDefinition.new()
	valid_motif.notes = [MotifDefinition.NoteDirection.NORTH, MotifDefinition.NoteDirection.WEST]
	valid_motif.note_holds = [true, false]
	assert_true(valid_motif.is_valid_sequence(), "Parallel non-empty notes/note_holds must be valid")


func test_all_motifs_load_with_valid_tap_hold_sequences() -> void:
	var found_paths: Array[String] = _list_tres_files("res://data/motifs")
	assert_eq(found_paths.size(), EXPECTED_MOTIF_PATHS.size(), "Expected 2 Loch Mor motifs")

	var by_id: Dictionary[StringName, MotifDefinition] = {}
	for path: String in found_paths:
		var res: Resource = load(path)
		assert_not_null(res, "Expected MotifDefinition at %s" % path)
		assert_true(res is MotifDefinition, "%s must be MotifDefinition" % path)
		var motif: MotifDefinition = res as MotifDefinition
		assert_ne(motif.motif_id, &"", "motif_id must not be empty (%s)" % path)
		assert_ne(motif.display_title.strip_edges(), "", "display_title must not be empty (%s)" % path)
		assert_true(motif.is_valid_sequence(), "notes/note_holds must be valid parallel arrays (%s)" % path)
		assert_eq(motif.notes.size(), motif.note_holds.size())
		assert_gt(motif.hold_threshold_sec, 0.0)
		assert_ne(motif.harmonic_response_bus, &"")
		_assert_no_banned_jargon(motif.display_title, path)
		by_id[motif.motif_id] = motif

	assert_true(by_id.has(&"motif_loch_mor_calling"), "Missing motif_loch_mor_calling")
	var calling: MotifDefinition = by_id[&"motif_loch_mor_calling"]
	assert_eq(calling.display_title, "Calling Song")
	assert_eq(calling.notes, Array([
		MotifDefinition.NoteDirection.NORTH,
		MotifDefinition.NoteDirection.EAST,
		MotifDefinition.NoteDirection.SOUTH,
		MotifDefinition.NoteDirection.WEST,
	], TYPE_INT, &"", null))
	assert_eq(calling.note_holds, Array([false, false, true, false], TYPE_BOOL, &"", null))
	assert_false(calling.requires_eight_dir)

	assert_true(by_id.has(&"motif_loch_mor_unbinding"), "Missing motif_loch_mor_unbinding")
	var unbinding: MotifDefinition = by_id[&"motif_loch_mor_unbinding"]
	assert_eq(unbinding.display_title, "Unbinding Song")
	assert_eq(unbinding.notes, Array([
		MotifDefinition.NoteDirection.NORTH,
		MotifDefinition.NoteDirection.WEST,
		MotifDefinition.NoteDirection.SOUTH,
		MotifDefinition.NoteDirection.EAST,
	], TYPE_INT, &"", null))
	assert_eq(unbinding.note_holds, Array([true, false, false, true], TYPE_BOOL, &"", null))
	assert_false(unbinding.requires_eight_dir)


func test_all_folio_entries_load_with_plain_english_copy() -> void:
	var found_paths: Array[String] = _list_tres_files("res://data/folio")
	assert_eq(found_paths.size(), EXPECTED_FOLIO_PATHS.size(), "Expected 4 Loch Mor Folio entries")

	var by_id: Dictionary[StringName, FolioEntry] = {}
	for path: String in found_paths:
		var res: Resource = load(path)
		assert_not_null(res, "Expected FolioEntry at %s" % path)
		assert_true(res is FolioEntry, "%s must be FolioEntry" % path)
		var entry: FolioEntry = res as FolioEntry
		assert_ne(entry.entry_id, &"", "entry_id must not be empty (%s)" % path)
		assert_eq(entry.domain_id, &"loch_mor", "domain_id must be loch_mor (%s)" % path)
		assert_ne(entry.title.strip_edges(), "", "title must not be empty (%s)" % path)
		assert_ne(entry.prose_body.strip_edges(), "", "prose_body must not be empty (%s)" % path)
		assert_ne(entry.quick_page_summary.strip_edges(), "", "quick_page_summary must not be empty (%s)" % path)
		_assert_no_banned_jargon(entry.title, path + ".title")
		_assert_no_banned_jargon(entry.prose_body, path + ".prose_body")
		_assert_no_banned_jargon(entry.quick_page_summary, path + ".quick_page_summary")
		_assert_no_banned_jargon(entry.margin_note, path + ".margin_note")
		_assert_no_banned_jargon(entry.linked_marginalia_note, path + ".linked_marginalia_note")
		by_id[entry.entry_id] = entry

	assert_eq(by_id.size(), 4, "All 4 FolioEntry IDs must be unique")

	var sheep: FolioEntry = by_id[&"clue_sheep_line"]
	assert_eq(sheep.category, FolioEntry.Category.OBSERVATION)
	assert_eq(sheep.title, "The Sheep Won't Cross")
	assert_eq(sheep.quick_page_summary, "Stay behind the white stones.")

	var stars: FolioEntry = by_id[&"clue_star_water"]
	assert_eq(stars.category, FolioEntry.Category.OBSERVATION)
	assert_eq(stars.title, "Stars in the Dark Water")
	assert_eq(stars.quick_page_summary, "The dark pond reflects impossible stars.")

	var tracks: FolioEntry = by_id[&"clue_backwards_tracks"]
	assert_eq(tracks.category, FolioEntry.Category.OBSERVATION)
	assert_eq(tracks.title, "Backwards Hoofprints")
	assert_eq(tracks.quick_page_summary, "Horse tracks point the wrong way.")

	var pulled: FolioEntry = by_id[&"clue_pulled_under"]
	assert_eq(pulled.category, FolioEntry.Category.FAILURE_SKETCH)
	assert_eq(pulled.title, "Pulled Under")
	assert_eq(pulled.quick_page_summary, "Stay on dry rock—don't step in the mud.")
	assert_ne(pulled.margin_note.strip_edges(), "", "Pulled Under should carry a human margin note")
	assert_true(pulled.linked_entry_ids.has(&"recipe_rowan_ash_cord"), "Pulled Under must link recipe_rowan_ash_cord")
	assert_true(pulled.linked_entry_ids.has(&"motif_loch_mor_unbinding"), "Pulled Under must link motif_loch_mor_unbinding")
	assert_ne(pulled.linked_marginalia_note.strip_edges(), "", "Pulled Under must include connected Fireside Plan note")


func test_craft_ingredients_and_recipe_contracts() -> void:
	var found_paths: Array[String] = _list_tres_files("res://data/craft")
	assert_eq(
		found_paths.size(),
		EXPECTED_INGREDIENT_PATHS.size() + EXPECTED_RECIPE_PATHS.size(),
		"Expected 4 ingredients and 1 recipe under data/craft"
	)

	var ingredients_by_id: Dictionary[StringName, IngredientDefinition] = {}
	var recipes_by_id: Dictionary[StringName, HearthRecipe] = {}

	for path: String in found_paths:
		var res: Resource = load(path)
		assert_not_null(res, "Expected craft resource at %s" % path)
		if res is IngredientDefinition:
			var ing: IngredientDefinition = res as IngredientDefinition
			assert_ne(ing.ingredient_id, &"", "ingredient_id must not be empty (%s)" % path)
			assert_ne(ing.display_name.strip_edges(), "", "display_name must not be empty (%s)" % path)
			assert_ne(ing.region_hint.strip_edges(), "", "region_hint must not be empty (%s)" % path)
			assert_ne(ing.herbalist_note.strip_edges(), "", "herbalist_note must not be empty (%s)" % path)
			_assert_no_banned_jargon(ing.display_name, path + ".display_name")
			_assert_no_banned_jargon(ing.region_hint, path + ".region_hint")
			_assert_no_banned_jargon(ing.herbalist_note, path + ".herbalist_note")
			ingredients_by_id[ing.ingredient_id] = ing
		elif res is HearthRecipe:
			var rec: HearthRecipe = res as HearthRecipe
			assert_ne(rec.recipe_id, &"", "recipe_id must not be empty (%s)" % path)
			assert_ne(rec.output_item_id, &"", "output_item_id must not be empty (%s)" % path)
			assert_ne(rec.display_name.strip_edges(), "", "display_name must not be empty (%s)" % path)
			assert_ne(rec.guidebook_summary.strip_edges(), "", "guidebook_summary must not be empty (%s)" % path)
			_assert_no_banned_jargon(rec.display_name, path + ".display_name")
			_assert_no_banned_jargon(rec.guidebook_summary, path + ".guidebook_summary")
			recipes_by_id[rec.recipe_id] = rec
		else:
			fail_test("Unexpected resource type in data/craft: %s" % path)

	assert_eq(ingredients_by_id.size(), 4, "All 4 Loch Mor ingredients must load with unique IDs")
	assert_true(ingredients_by_id[&"ing_mutton_tallow"].is_common_forageable)
	assert_true(ingredients_by_id[&"ing_rowan_bark"].is_common_forageable)
	assert_true(ingredients_by_id[&"ing_bog_salt"].is_common_forageable)
	assert_false(
		ingredients_by_id[&"ing_braided_hemp"].is_common_forageable,
		"Braided Hemp must be non-common so ruined batches never permanently soft-lock the player"
	)

	assert_true(recipes_by_id.has(&"recipe_rowan_ash_cord"), "Missing recipe_rowan_ash_cord")
	var recipe: HearthRecipe = recipes_by_id[&"recipe_rowan_ash_cord"]
	assert_eq(recipe.output_item_id, &"rowan_ash_waxed_cord")
	assert_eq(recipe.display_name, "Rowan-Ash Waxed Cord")
	assert_true(recipe.is_mythic_tool)
	assert_lt(recipe.sweet_spot_min_heat, recipe.sweet_spot_max_heat)
	assert_lt(recipe.sweet_spot_max_heat, recipe.scorch_heat_threshold)
	assert_eq(recipe.steps.size(), 4, "Rowan-Ash Waxed Cord must have 4 ordered steps")

	var expected_order: Array[StringName] = [
		&"ing_mutton_tallow",
		&"ing_rowan_bark",
		&"ing_bog_salt",
		&"ing_braided_hemp",
	]
	for i: int in range(recipe.steps.size()):
		var step: HearthRecipeStep = recipe.steps[i]
		assert_not_null(step, "Recipe step %d must not be null" % i)
		assert_eq(step.required_ingredient_id, expected_order[i], "Step %d ingredient order mismatch" % i)
		assert_true(
			ingredients_by_id.has(step.required_ingredient_id),
			"Step %d ingredient %s must exist in data/craft" % [i, String(step.required_ingredient_id)]
		)
		assert_true(
			recipe.required_ingredients.has(step.required_ingredient_id),
			"Step %d ingredient %s must be declared in required_ingredients" % [i, String(step.required_ingredient_id)]
		)
		assert_gt(int(recipe.required_ingredients[step.required_ingredient_id]), 0)
		assert_gte(step.min_heat_required, 0.0)
		assert_lte(step.min_heat_required, step.max_heat_allowed, "Step %d must have min <= max heat" % i)
		assert_lt(
			step.max_heat_allowed,
			recipe.scorch_heat_threshold,
			"Step %d max_heat_allowed must be strictly below scorch_heat_threshold" % i
		)
		assert_ne(step.instruction_line.strip_edges(), "")
		assert_ne(step.crofter_whisper.strip_edges(), "")
		assert_ne(step.wrong_order_failure_note.strip_edges(), "")
		_assert_no_banned_jargon(step.instruction_line, "step_%d.instruction_line" % i)
		_assert_no_banned_jargon(step.crofter_whisper, "step_%d.crofter_whisper" % i)
		_assert_no_banned_jargon(step.wrong_order_failure_note, "step_%d.wrong_order_failure_note" % i)
		_assert_no_banned_jargon(step.cold_failure_note, "step_%d.cold_failure_note" % i)
		_assert_no_banned_jargon(step.hot_failure_note, "step_%d.hot_failure_note" % i)

	assert_almost_eq(recipe.steps[0].min_heat_required, 0.0, 0.001)
	assert_almost_eq(recipe.steps[1].min_heat_required, 52.0, 0.001)
	assert_almost_eq(recipe.steps[2].min_heat_required, 45.0, 0.001)
	assert_almost_eq(recipe.steps[3].min_heat_required, 52.0, 0.001)


func test_myth_encounter_config_cross_references() -> void:
	var found_paths: Array[String] = _list_tres_files("res://data/myths")
	assert_eq(found_paths.size(), EXPECTED_MYTH_PATHS.size(), "Expected 1 myth encounter config")

	var res: Resource = load("res://data/myths/kelpie_loch_mor.tres")
	assert_not_null(res)
	assert_true(res is MythEncounterConfig)
	var cfg: MythEncounterConfig = res as MythEncounterConfig

	assert_eq(cfg.myth_id, &"kelpie_loch_mor")
	assert_eq(cfg.domain_id, &"loch_mor")
	assert_eq(cfg.threshold_cairn_id, &"cairn_loch_mor_south")

	assert_not_null(cfg.calling_motif, "calling_motif cross-reference must load")
	assert_eq(cfg.calling_motif.motif_id, &"motif_loch_mor_calling")
	assert_true(cfg.calling_motif.is_valid_sequence())

	assert_not_null(cfg.unbinding_motif, "unbinding_motif cross-reference must load")
	assert_eq(cfg.unbinding_motif.motif_id, &"motif_loch_mor_unbinding")
	assert_true(cfg.unbinding_motif.is_valid_sequence())

	var recipe_res: Resource = load("res://data/craft/recipe_rowan_ash_cord.tres")
	assert_true(recipe_res is HearthRecipe)
	var recipe: HearthRecipe = recipe_res as HearthRecipe
	assert_eq(cfg.required_tool_item_id, recipe.output_item_id, "Myth tool ID must match HearthRecipe output_item_id")

	var failure_res: Resource = load("res://data/folio/clue_pulled_under.tres")
	assert_true(failure_res is FolioEntry)
	var failure_entry: FolioEntry = failure_res as FolioEntry
	assert_eq(cfg.failure_clue_entry_id, failure_entry.entry_id, "Myth failure clue ID must match FolioEntry")
	assert_eq(failure_entry.category, FolioEntry.Category.FAILURE_SKETCH)

	assert_gt(cfg.surge_peak_water_y, cfg.surge_base_water_y)
	assert_gt(cfg.surge_wave_duration_sec, 0.0)
	assert_gt(cfg.lull_approach_duration_sec, 0.0)
	assert_gt(cfg.guided_tool_range_m, 0.0)
	assert_eq(cfg.max_forgiveness_tier, 3)
	assert_eq(cfg.forgiveness_tier_multipliers.size(), cfg.max_forgiveness_tier + 1)
	assert_almost_eq(cfg.forgiveness_tier_multipliers[0], 0.60, 0.001)
	assert_almost_eq(cfg.forgiveness_tier_multipliers[1], 0.72, 0.001)
	assert_almost_eq(cfg.forgiveness_tier_multipliers[2], 0.85, 0.001)
	assert_almost_eq(cfg.forgiveness_tier_multipliers[3], 1.00, 0.001)
