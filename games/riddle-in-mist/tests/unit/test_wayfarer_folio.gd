extends GutTest

const BANNED_DEV_JARGON: Array[String] = [
	"Last Dry Cairn",
	"Amber Light",
	"Hearth Rite Ribbon",
]

class _PlanEvent:
	var clue_id: StringName = &""
	var recipe_id: StringName = &""
	var motif_id: StringName = &""


var _controller: WayfarerFolioController = null
var _plan_events: Array[_PlanEvent] = []


func before_each() -> void:
	WorldState.reset_for_test()
	InputRouter.reset_for_test()
	_plan_events.clear()
	if not EventBus.fireside_plan_linked.is_connected(_on_fireside_plan_linked):
		var _e: int = EventBus.fireside_plan_linked.connect(_on_fireside_plan_linked)
	_controller = WayfarerFolioController.new()
	add_child_autofree(_controller)


func after_each() -> void:
	if EventBus.fireside_plan_linked.is_connected(_on_fireside_plan_linked):
		EventBus.fireside_plan_linked.disconnect(_on_fireside_plan_linked)
	WorldState.reset_for_test()
	InputRouter.reset_for_test()
	_controller = null


func _on_fireside_plan_linked(clue_id: StringName, recipe_id: StringName, motif_id: StringName) -> void:
	var ev: _PlanEvent = _PlanEvent.new()
	ev.clue_id = clue_id
	ev.recipe_id = recipe_id
	ev.motif_id = motif_id
	_plan_events.append(ev)


func _assert_no_banned_jargon(text: String, context_label: String) -> void:
	var lowered: String = text.to_lower()
	for banned: String in BANNED_DEV_JARGON:
		assert_false(
			lowered.contains(banned.to_lower()),
			"Banned dev jargon '%s' leaked into UI text (%s): %s" % [banned, context_label, text]
		)


func test_controller_layer_and_resource_loading() -> void:
	assert_eq(_controller.layer, 20, "WayfarerFolioController must render on post-fog layer 20")
	assert_not_null(_controller.quick_bookmark)
	assert_not_null(_controller.full_spread)
	assert_not_null(_controller.notification_stack)
	assert_eq(_controller.folio_entries.size(), 4, "Should load all 4 Loch Mor folio .tres entries")
	assert_eq(_controller.motif_definitions.size(), 2, "Should load both Loch Mor motif .tres definitions")
	assert_not_null(_controller.belt_tool_recipe, "Should load Rowan-Ash Waxed Cord HearthRecipe")
	assert_eq(_controller.belt_tool_recipe.recipe_id, &"recipe_rowan_ash_cord")


func test_quick_bookmark_width_strictly_within_25_percent_across_viewports() -> void:
	var qb: QuickBookmarkView = _controller.quick_bookmark

	# Standard 1280x800 Steam Deck floor: 286 px = 22.3% (<= 320 px)
	_controller.apply_viewport_layout(Vector2(1280.0, 800.0))
	assert_eq(qb.compute_clamped_width(1280.0), 286.0)
	assert_lte(qb.size.x, 320.0, "Quick Bookmark must be <= 320 px (25%) at 1280x800")
	assert_lte(qb.size.x / 1280.0, 0.25, "Quick Bookmark width ratio must be <= 25% at 1280x800")

	# Narrower viewport (1000x700): clamped strictly to floor(1000 * 0.25) = 250 px
	_controller.apply_viewport_layout(Vector2(1000.0, 700.0))
	assert_eq(qb.compute_clamped_width(1000.0), 250.0)
	assert_lte(qb.size.x, 250.0, "Quick Bookmark must clamp <= floor(viewport_width * 0.25)")

	# Compact viewport (800x600): clamped strictly to 200 px
	_controller.apply_viewport_layout(Vector2(800.0, 600.0))
	assert_eq(qb.compute_clamped_width(800.0), 200.0)
	assert_lte(qb.size.x, 200.0)


func test_quick_bookmark_auto_tucks_on_hazard_and_never_pauses_world() -> void:
	var qb: QuickBookmarkView = _controller.quick_bookmark

	InputRouter.set_folio_quick_open(true)
	assert_false(qb.is_tucked, "Quick Bookmark should be visible when opened outside hazard")
	assert_false(get_tree().paused, "Opening Quick Bookmark must never pause the world")

	_controller.set_hazard_state(true)
	assert_true(WorldState.is_in_hazard, "set_hazard_state(true) must update WorldState.is_in_hazard")
	assert_true(qb.is_tucked, "Quick Bookmark must auto-tuck cleanly on hazard")
	assert_false(get_tree().paused, "Hazard tuck must leave world 100% live")

	_controller.set_hazard_state(false)
	assert_false(WorldState.is_in_hazard)
	assert_false(qb.is_tucked, "Quick Bookmark should return cleanly once hazard clears")

	# Opening Full Folio Spread suppresses Quick Bookmark without pausing simulation
	InputRouter.set_folio_full_open(true)
	assert_true(_controller.full_spread.visible, "Full Folio Spread must open on folio_full_toggled(true)")
	assert_true(qb.is_tucked, "Quick Bookmark should tuck while Full Folio Spread is open")
	assert_false(get_tree().paused, "Full Folio Spread must stay strictly non-pausing")

	InputRouter.set_folio_full_open(false)
	assert_false(_controller.full_spread.visible)
	assert_false(qb.is_tucked, "Quick Bookmark should reappear when Full Folio Spread closes")


func test_three_distinct_verbs_mutate_world_state_and_update_quick_bookmark() -> void:
	var spread: FullFolioSpreadView = _controller.full_spread
	var qb: QuickBookmarkView = _controller.quick_bookmark

	# Initial idle verb labels
	spread.select_observation(&"clue_pulled_under")
	assert_eq(spread.get_bookmark_button_text(), "Bookmark Note")
	assert_eq(spread.get_belt_button_text(), "Carry on Belt")
	assert_eq(spread.get_song_button_text(&"motif_loch_mor_calling"), "Set Active Song")
	assert_eq(spread.get_song_button_text(&"motif_loch_mor_unbinding"), "Set Active Song")
	assert_false(qb.wax_seal_indicator.visible, "Wax seal must stay hidden when belt is empty")

	# Verb 1: Bookmark Note -> Bookmarked
	spread.press_bookmark_note()
	assert_eq(WorldState.bookmarked_clue_id, &"clue_pulled_under")
	assert_eq(spread.get_bookmark_button_text(), "Bookmarked")
	assert_true(qb.note_label.text.contains("Stay on dry rock"), "Quick Bookmark must display bookmarked summary")

	# Switching tabs shows Bookmark Note for non-bookmarked entry
	spread.select_observation(&"clue_sheep_line")
	assert_eq(spread.get_bookmark_button_text(), "Bookmark Note")

	# Verb 2: Carry on Belt -> On Belt (and toggles off cleanly)
	spread.press_carry_on_belt()
	assert_eq(WorldState.equipped_belt_item_id, &"rowan_ash_waxed_cord")
	assert_eq(spread.get_belt_button_text(), "On Belt")
	assert_true(qb.wax_seal_indicator.visible, "Crimson wax seal must appear when tool is on belt")

	spread.press_carry_on_belt()
	assert_eq(WorldState.equipped_belt_item_id, &"")
	assert_eq(spread.get_belt_button_text(), "Carry on Belt")
	assert_false(qb.wax_seal_indicator.visible, "Crimson wax seal must hide when tool is unequipped")

	# Verb 3: Set Active Song -> Active Song
	spread.press_set_active_song(&"motif_loch_mor_unbinding")
	assert_eq(WorldState.active_song_id, &"motif_loch_mor_unbinding")
	assert_eq(spread.get_song_button_text(&"motif_loch_mor_unbinding"), "Active Song")
	assert_eq(spread.get_song_button_text(&"motif_loch_mor_calling"), "Set Active Song")
	assert_eq(qb.song_title_label.text, "Unbinding Song")
	assert_not_null(qb.diamond_renderer.get_motif())
	assert_eq(qb.diamond_renderer.get_motif().motif_id, &"motif_loch_mor_unbinding")


func test_fireside_plan_links_at_hearth_and_guides_politely_in_mist() -> void:
	var spread: FullFolioSpreadView = _controller.full_spread
	var qb: QuickBookmarkView = _controller.quick_bookmark

	# Outside hearth (in mist): Bookmark Note, Belt Tool & Active Song still work without lockout,
	# but Fireside Plan stays unlinked and guides the player to a fireplace.
	_controller.set_hearth_state(false)
	assert_false(WorldState.is_at_hearth)
	assert_false(qb.is_hearth_palette)

	spread.select_observation(&"clue_pulled_under")
	spread.press_bookmark_note()
	spread.press_carry_on_belt()
	spread.press_set_active_song(&"motif_loch_mor_unbinding")

	assert_eq(WorldState.bookmarked_clue_id, &"clue_pulled_under", "Field bookmarking must work outside hearth")
	assert_eq(WorldState.active_song_id, &"motif_loch_mor_unbinding", "Active Song must work outside hearth")
	assert_false(spread.is_fireside_plan_linked, "Fireside Plan must not link outside a hearth")
	assert_false(spread.is_connected_note_visible(), "Connected Note must stay hidden outside a hearth")
	assert_eq(_plan_events.size(), 0, "fireside_plan_linked must not emit outside a hearth")
	assert_true(
		spread.get_plan_guidance_text().to_lower().contains("fireplace"),
		"Outside hearth, Fireside Plan should politely guide the player to a warm fireplace"
	)

	# Sit by a hearth: palette shifts warm amber, Fireside Plan links, Connected Note reveals, signal emits
	_controller.set_hearth_state(true)
	assert_true(WorldState.is_at_hearth)
	assert_true(qb.is_hearth_palette, "Quick Bookmark must shift to warm hearth palette at hearth")
	assert_true(spread.is_hearth_palette, "Full Spread must shift to warm hearth palette at hearth")
	assert_true(spread.is_fireside_plan_linked, "Matching Clue + Cord + Unbinding Song at hearth must link plan")
	assert_true(spread.is_connected_note_visible(), "Connected Note must reveal when Fireside Plan links")
	assert_true(
		spread.get_connected_note_text().contains("Stand on dry stone and play the Calling Song"),
		"Connected Note must come from clue_pulled_under.tres linked_marginalia_note"
	)
	assert_eq(_plan_events.size(), 1, "fireside_plan_linked must emit once upon linking at hearth")
	var ev0: _PlanEvent = _plan_events[0]
	assert_eq(ev0.clue_id, &"clue_pulled_under")
	assert_eq(ev0.recipe_id, &"recipe_rowan_ash_cord")
	assert_eq(ev0.motif_id, &"motif_loch_mor_unbinding")

	# Redundant refresh must not emit duplicate signal
	_controller.refresh_from_world_state()
	assert_eq(_plan_events.size(), 1, "Redundant refresh must not duplicate fireside_plan_linked signal")

	# Switching to clue_star_water also links cleanly at hearth
	spread.select_observation(&"clue_star_water")
	spread.press_bookmark_note()
	assert_true(spread.is_fireside_plan_linked, "clue_star_water + Cord + Unbinding Song must also link at hearth")
	assert_eq(_plan_events.size(), 2)
	var ev1: _PlanEvent = _plan_events[1]
	assert_eq(ev1.clue_id, &"clue_star_water")
	assert_eq(ev1.recipe_id, &"recipe_rowan_ash_cord")
	assert_eq(ev1.motif_id, &"motif_loch_mor_unbinding")

	# Non-matching clue unlinks smoothly with zero punitive lockout
	spread.select_observation(&"clue_sheep_line")
	spread.press_bookmark_note()
	assert_false(spread.is_fireside_plan_linked)
	assert_false(spread.is_connected_note_visible())


func test_vellum_notification_stack_queue_and_3_8s_expiry() -> void:
	var stack: VellumNotificationStack = _controller.notification_stack
	assert_eq(stack.mouse_filter, Control.MOUSE_FILTER_IGNORE, "Notification stack must never block input")
	assert_eq(stack.get_active_count(), 0)
	assert_eq(stack.get_latest_kicker(), "")
	assert_eq(stack.get_latest_body(), "")

	# Listening to EventBus.folio_notification_requested
	EventBus.folio_notification_requested.emit("Book Updated", "Stars in the Dark Water")
	assert_eq(stack.get_active_count(), 1)
	assert_eq(stack.get_latest_kicker(), "Book Updated")
	assert_eq(stack.get_latest_body(), "Stars in the Dark Water")

	# Step 2.0 s -> first slip still alive
	stack.step_notifications(2.0)
	assert_eq(stack.get_active_count(), 1)

	# Push second slip via direct API
	stack.push_notification("Recipe Added", "Rowan-Ash Waxed Cord")
	assert_eq(stack.get_active_count(), 2)
	assert_eq(stack.get_latest_kicker(), "Recipe Added")
	assert_eq(stack.get_latest_body(), "Rowan-Ash Waxed Cord")

	# Step 1.85 s -> first slip expires (3.85 s >= 3.8 s), second remains (1.85 s)
	stack.step_notifications(1.85)
	assert_eq(stack.get_active_count(), 1)
	assert_eq(stack.get_latest_kicker(), "Recipe Added")

	# Step 2.0 s -> second slip expires cleanly
	stack.step_notifications(2.0)
	assert_eq(stack.get_active_count(), 0)
	assert_eq(stack.get_latest_kicker(), "")
	assert_eq(stack.get_latest_body(), "")


func test_compass_diamond_renderer_four_and_eight_dir_and_live_progress() -> void:
	var renderer: CompassDiamondRenderer = _controller.quick_bookmark.diamond_renderer
	_controller.full_spread.press_set_active_song(&"motif_loch_mor_calling")
	assert_false(renderer.is_eight_direction_mode(), "Loch Mor Calling Song uses 4-point Compass Diamonds")

	EventBus.motif_note_progress.emit(&"motif_loch_mor_calling", 2, 4)
	assert_eq(renderer.get_matched_count(), 2, "Quick Bookmark diamonds must reflect live motif_note_progress")

	EventBus.motif_matched.emit(&"motif_loch_mor_calling")
	assert_eq(renderer.get_matched_count(), 4, "motif_matched must highlight all notes")

	EventBus.motif_damped.emit(&"NORTH", false)
	assert_eq(renderer.get_matched_count(), 0, "motif_damped must reset matched note progress")

	# Verify 8-dir expansion contract (M3+ readiness)
	var eight_dir_motif: MotifDefinition = MotifDefinition.new()
	eight_dir_motif.motif_id = &"motif_m3_test_eight"
	eight_dir_motif.display_title = "Gale Song"
	eight_dir_motif.requires_eight_dir = true
	eight_dir_motif.notes = [
		MotifDefinition.NoteDirection.NE,
		MotifDefinition.NoteDirection.SE,
		MotifDefinition.NoteDirection.SW,
		MotifDefinition.NoteDirection.NW,
	]
	eight_dir_motif.note_holds = [false, true, false, true]

	var standalone: CompassDiamondRenderer = CompassDiamondRenderer.new()
	add_child_autofree(standalone)
	standalone.set_motif(eight_dir_motif, false)
	assert_true(standalone.is_eight_direction_mode(), "CompassDiamondRenderer must expand cleanly to 8-dir mode")
	standalone.set_hearth_palette(true)
	assert_true(standalone.is_hearth_palette())


func test_gaze_clue_logged_pushes_margin_notification() -> void:
	var _logged: bool = WorldState.log_clue(&"clue_star_water")
	assert_eq(_controller.notification_stack.get_active_count(), 1)
	assert_eq(_controller.notification_stack.get_latest_kicker(), "Book Updated")
	assert_eq(_controller.notification_stack.get_latest_body(), "Stars in the Dark Water")


func test_zero_banned_dev_jargon_across_all_folio_ui_states() -> void:
	var spread: FullFolioSpreadView = _controller.full_spread
	var tab_ids: Array[StringName] = spread.get_observation_tab_ids()
	assert_eq(tab_ids.size(), 4, "Expected all 4 Loch Mor observation tabs")

	for at_hearth: bool in [false, true]:
		_controller.set_hearth_state(at_hearth)
		for clue_id: StringName in tab_ids:
			spread.select_observation(clue_id)
			spread.press_bookmark_note()
			WorldState.set_belt_tool(&"rowan_ash_waxed_cord")
			WorldState.set_active_song(&"motif_loch_mor_unbinding")
			_controller.refresh_from_world_state()
			for ui_text: String in _controller.get_all_displayed_texts():
				_assert_no_banned_jargon(
					ui_text,
					"hearth=%s clue=%s" % [str(at_hearth), String(clue_id)]
				)


func test_controller_disconnects_event_bus_signals_on_exit_tree() -> void:
	var transient: WayfarerFolioController = WayfarerFolioController.new()
	add_child(transient)
	assert_true(EventBus.folio_quick_toggled.is_connected(transient._on_folio_quick_toggled))
	assert_true(EventBus.folio_notification_requested.is_connected(transient.notification_stack._on_notification_requested))

	remove_child(transient)
	assert_false(
		EventBus.folio_quick_toggled.is_connected(transient._on_folio_quick_toggled),
		"Controller must disconnect EventBus.folio_quick_toggled in _exit_tree()"
	)
	assert_false(
		EventBus.folio_full_toggled.is_connected(transient._on_folio_full_toggled),
		"Controller must disconnect EventBus.folio_full_toggled in _exit_tree()"
	)
	assert_false(
		EventBus.gaze_clue_logged.is_connected(transient._on_gaze_clue_logged),
		"Controller must disconnect EventBus.gaze_clue_logged in _exit_tree()"
	)
	assert_false(
		EventBus.folio_notification_requested.is_connected(transient.notification_stack._on_notification_requested),
		"VellumNotificationStack must disconnect EventBus.folio_notification_requested in _exit_tree()"
	)
	assert_false(
		EventBus.parley_started.is_connected(transient._on_parley_started),
		"Controller must disconnect EventBus.parley_started in _exit_tree()"
	)
	assert_false(
		EventBus.instrument_ready_changed.is_connected(transient._on_instrument_ready_changed),
		"Controller must disconnect EventBus.instrument_ready_changed in _exit_tree()"
	)
	transient.free()


func test_quick_bookmark_starts_tucked_peeks_on_instrument_and_suppresses_on_parley_and_craft() -> void:
	var qb: QuickBookmarkView = _controller.quick_bookmark

	# Regression: Zero-HUD default (starts tucked), stains clipped inside bounds, fits 2-line notes
	assert_true(qb.is_tucked, "Quick Bookmark must start tucked by default until Tab/D-Pad Up or Instrument Ready")
	assert_true(qb.clip_contents, "Quick Bookmark must clip salt-stain circles inside leaf bounds")
	_controller.apply_viewport_layout(Vector2(1280.0, 800.0))
	assert_gte(qb.size.y, 156.0, "Quick Bookmark height must cleanly fit wrapped 2-line notes")

	# Holding Q / LB (instrument_ready) auto-peeks Quick Bookmark and tucks back on release
	InputRouter.process_action_state(&"instrument_ready", true)
	assert_false(qb.is_tucked, "Quick Bookmark must auto-peek while braced in Instrument Mode")
	InputRouter.process_action_state(&"instrument_ready", false)
	assert_true(qb.is_tucked, "Quick Bookmark must tuck back when leaving Instrument Mode if not toggled open")

	# Manually toggling open with Tab / D-Pad Up stays open until toggled off or suppressed by Parley/Craft
	InputRouter.set_folio_quick_open(true)
	assert_false(qb.is_tucked)

	EventBus.parley_started.emit(&"old_mairi")
	assert_true(qb.is_tucked, "Quick Bookmark must auto-tuck during Parley so it never overlaps dialogue")
	EventBus.parley_ended.emit(&"old_mairi")
	assert_false(qb.is_tucked, "Quick Bookmark must restore after Parley ends if user had it open")

	EventBus.hearth_craft_started.emit(&"recipe_rowan_ash_cord")
	assert_true(qb.is_tucked, "Quick Bookmark must auto-tuck during Hearth-Craft overlay")
	EventBus.hearth_craft_ended.emit(&"recipe_rowan_ash_cord")
	assert_false(qb.is_tucked, "Quick Bookmark must restore after leaving Hearth-Craft")
