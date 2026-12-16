extends Node

## Central typed signal hub for M0+ subsystems (zero hard cross-scene node paths).

signal surface_changed(surface_id: StringName, is_submerged: bool)
signal vitality_changed(current_hits: int, max_hits: int)
signal vitality_depleted()
signal chilled_soaked_changed(is_chilled: bool)
signal exertion_changed(exertion_ratio: float)

signal camera_state_changed(state_id: StringName)
signal gaze_beat_one_settled(clue_id: StringName)
signal gaze_clue_logged(clue_id: StringName)

signal instrument_ready_changed(is_ready: bool)
signal strum_triggered(direction_id: StringName)
signal tool_apply_triggered()
signal evade_triggered()
signal ward_disrupt_triggered()
signal interact_triggered()

signal input_modality_changed(modality: int)
signal stride_gear_changed(gear: int)
signal accessibility_changed(setting_name: StringName, enabled: bool)
signal pause_toggled(is_paused: bool)

## M1 Foundation Signals
signal inventory_changed(item_id: StringName, new_count: int)
signal belt_tool_changed(item_id: StringName)
signal folio_notification_requested(kicker: String, body: String)
signal recipe_mastered(recipe_id: StringName)
signal threshold_recovery_executed(domain_id: StringName, cairn_id: StringName, failure_clue_id: StringName)
signal save_completed(tier: StringName, slot_id: String)

## M1.2 Interactive Subsystem Signals
signal strum_hold_bloomed(direction_id: StringName)
signal strum_released(direction_id: StringName, hold_duration_sec: float, is_hold: bool)
signal motif_note_progress(motif_id: StringName, matched_count: int, total_count: int)
signal motif_matched(motif_id: StringName)
signal motif_damped(direction_id: StringName, is_hold: bool)

signal folio_quick_toggled(is_open: bool)
signal folio_full_toggled(is_open: bool)
signal folio_bookmark_changed(clue_id: StringName)
signal active_song_changed(motif_id: StringName)
signal cycle_song_requested()
signal fireside_plan_linked(clue_id: StringName, recipe_id: StringName, motif_id: StringName)

signal hearth_craft_started(recipe_id: StringName)
signal hearth_craft_ended(recipe_id: StringName)
signal hearth_craft_step_completed(recipe_id: StringName, step_index: int, whisper: String)
signal hearth_craft_ruined(recipe_id: StringName, reason: String, consumed_items: Array[StringName])
signal hearth_craft_completed(recipe_id: StringName, output_item_id: StringName, used_swift_craft: bool)

signal guided_tool_applied(item_id: StringName, target_id: StringName, succeeded: bool)
signal parley_started(speaker_id: StringName)
signal parley_ended(speaker_id: StringName)

## M1.3 Loch Mór Myth Encounter Signals
signal myth_state_changed(myth_id: StringName, previous_state: StringName, next_state: StringName)
signal myth_forgiveness_changed(myth_id: StringName, forgiveness_tier: int, opening_duration_sec: float)
signal myth_shockwave_telegraphed(myth_id: StringName, duration_sec: float)
signal myth_shockwave_resolved(myth_id: StringName, evaded: bool)
signal myth_surge_water_changed(domain_id: StringName, water_height_y: float)
