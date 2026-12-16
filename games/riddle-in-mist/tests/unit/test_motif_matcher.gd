extends GutTest

const CALLING_PATH: String = "res://data/motifs/loch_mor_calling.tres"
const UNBINDING_PATH: String = "res://data/motifs/loch_mor_unbinding.tres"
const STORY_DIFF_PATH: String = "res://data/difficulty/story.tres"
const WAYFARER_DIFF_PATH: String = "res://data/difficulty/wayfarer.tres"
const MYTHIC_DIFF_PATH: String = "res://data/difficulty/mythic.tres"


class _ProgressRecord:
	var motif_id: StringName = &""
	var matched_count: int = 0
	var total_count: int = 0

	func _init(p_motif_id: StringName, p_matched_count: int, p_total_count: int) -> void:
		motif_id = p_motif_id
		matched_count = p_matched_count
		total_count = p_total_count


class _DampRecord:
	var direction_id: StringName = &""
	var is_hold: bool = false

	func _init(p_direction_id: StringName, p_is_hold: bool) -> void:
		direction_id = p_direction_id
		is_hold = p_is_hold


class _StrumReleaseRecord:
	var direction_id: StringName = &""
	var hold_duration_sec: float = 0.0
	var is_hold: bool = false

	func _init(p_direction_id: StringName, p_hold_duration_sec: float, p_is_hold: bool) -> void:
		direction_id = p_direction_id
		hold_duration_sec = p_hold_duration_sec
		is_hold = p_is_hold


class _E2EStep:
	var move_vec: Vector2 = Vector2.ZERO
	var hold_dur: float = 0.15

	func _init(p_move_vec: Vector2, p_hold_dur: float) -> void:
		move_vec = p_move_vec
		hold_dur = p_hold_dur


var _progress_events: Array[_ProgressRecord] = []
var _matched_motifs: Array[StringName] = []
var _damped_events: Array[_DampRecord] = []
var _strum_released_events: Array[_StrumReleaseRecord] = []
var _tool_apply_count: int = 0


func before_each() -> void:
	get_tree().paused = false
	WorldState.reset_for_test()
	InputRouter.reset_for_test()
	_progress_events.clear()
	_matched_motifs.clear()
	_damped_events.clear()
	_strum_released_events.clear()
	_tool_apply_count = 0

	if not EventBus.motif_note_progress.is_connected(_on_motif_note_progress):
		var _e1: int = EventBus.motif_note_progress.connect(_on_motif_note_progress)
	if not EventBus.motif_matched.is_connected(_on_motif_matched):
		var _e2: int = EventBus.motif_matched.connect(_on_motif_matched)
	if not EventBus.motif_damped.is_connected(_on_motif_damped):
		var _e3: int = EventBus.motif_damped.connect(_on_motif_damped)
	if not EventBus.strum_released.is_connected(_on_strum_released):
		var _e4: int = EventBus.strum_released.connect(_on_strum_released)
	if not EventBus.tool_apply_triggered.is_connected(_on_tool_apply):
		var _e5: int = EventBus.tool_apply_triggered.connect(_on_tool_apply)


func after_each() -> void:
	get_tree().paused = false
	if EventBus.motif_note_progress.is_connected(_on_motif_note_progress):
		EventBus.motif_note_progress.disconnect(_on_motif_note_progress)
	if EventBus.motif_matched.is_connected(_on_motif_matched):
		EventBus.motif_matched.disconnect(_on_motif_matched)
	if EventBus.motif_damped.is_connected(_on_motif_damped):
		EventBus.motif_damped.disconnect(_on_motif_damped)
	if EventBus.strum_released.is_connected(_on_strum_released):
		EventBus.strum_released.disconnect(_on_strum_released)
	if EventBus.tool_apply_triggered.is_connected(_on_tool_apply):
		EventBus.tool_apply_triggered.disconnect(_on_tool_apply)
	InputRouter.reset_for_test()
	WorldState.reset_for_test()


func _on_motif_note_progress(motif_id: StringName, matched_count: int, total_count: int) -> void:
	_progress_events.append(_ProgressRecord.new(motif_id, matched_count, total_count))


func _on_motif_matched(motif_id: StringName) -> void:
	_matched_motifs.append(motif_id)


func _on_motif_damped(direction_id: StringName, is_hold: bool) -> void:
	_damped_events.append(_DampRecord.new(direction_id, is_hold))


func _on_strum_released(direction_id: StringName, hold_duration_sec: float, is_hold: bool) -> void:
	_strum_released_events.append(_StrumReleaseRecord.new(direction_id, hold_duration_sec, is_hold))


func _on_tool_apply() -> void:
	_tool_apply_count += 1


func _load_motif(path: String) -> MotifDefinition:
	var res: Resource = load(path)
	if res is MotifDefinition:
		var typed: MotifDefinition = res
		return typed
	assert_true(false, "Expected MotifDefinition at %s" % path)
	return null


func _load_difficulty(path: String) -> DifficultyConfig:
	var res: Resource = load(path)
	if res is DifficultyConfig:
		var typed: DifficultyConfig = res
		return typed
	assert_true(false, "Expected DifficultyConfig at %s" % path)
	return null


func _make_default_matcher() -> MotifMatcher:
	var matcher: MotifMatcher = MotifMatcher.new()
	matcher.register_motif(_load_motif(CALLING_PATH))
	matcher.register_motif(_load_motif(UNBINDING_PATH))
	return matcher


func test_calling_song_and_unbinding_song_tap_hold_match() -> void:
	var matcher: MotifMatcher = _make_default_matcher()
	var wayfarer: DifficultyConfig = _load_difficulty(WAYFARER_DIFF_PATH)

	# Calling Song: NORTH(tap), EAST(tap), SOUTH(hold), WEST(tap)
	var o1: MotifMatcher.MatchOutcome = matcher.push_strum(MotifDefinition.NoteDirection.NORTH, false, 1.0, wayfarer)
	assert_false(o1.matched)
	assert_false(o1.damped)
	assert_eq(o1.progress_motif_id, &"motif_loch_mor_calling")
	assert_eq(o1.matched_count, 1)
	assert_eq(o1.total_count, 4)

	var o2: MotifMatcher.MatchOutcome = matcher.push_strum(MotifDefinition.NoteDirection.EAST, false, 1.5, wayfarer)
	assert_false(o2.matched)
	assert_false(o2.damped)
	assert_eq(o2.matched_count, 2)

	var o3: MotifMatcher.MatchOutcome = matcher.push_strum(MotifDefinition.NoteDirection.SOUTH, true, 2.2, wayfarer)
	assert_false(o3.matched)
	assert_false(o3.damped)
	assert_eq(o3.matched_count, 3)

	var o4: MotifMatcher.MatchOutcome = matcher.push_strum(MotifDefinition.NoteDirection.WEST, false, 3.0, wayfarer)
	assert_true(o4.matched)
	assert_false(o4.damped)
	assert_eq(o4.matched_motif_id, &"motif_loch_mor_calling")
	assert_eq(o4.matched_count, 4)
	assert_eq(o4.total_count, 4)
	assert_eq(matcher.get_buffer_size(), 0, "Ring buffer must clear cleanly after complete match")

	# Unbinding Song: NORTH(hold), WEST(tap), SOUTH(tap), EAST(hold)
	var u1: MotifMatcher.MatchOutcome = matcher.push_strum(MotifDefinition.NoteDirection.NORTH, true, 4.0, wayfarer)
	assert_false(u1.matched)
	assert_false(u1.damped)
	assert_eq(u1.progress_motif_id, &"motif_loch_mor_unbinding")
	assert_eq(u1.matched_count, 1)

	var u2: MotifMatcher.MatchOutcome = matcher.push_strum(MotifDefinition.NoteDirection.WEST, false, 4.6, wayfarer)
	assert_eq(u2.matched_count, 2)

	var u3: MotifMatcher.MatchOutcome = matcher.push_strum(MotifDefinition.NoteDirection.SOUTH, false, 5.1, wayfarer)
	assert_eq(u3.matched_count, 3)

	var u4: MotifMatcher.MatchOutcome = matcher.push_strum(MotifDefinition.NoteDirection.EAST, true, 5.9, wayfarer)
	assert_true(u4.matched)
	assert_false(u4.damped)
	assert_eq(u4.matched_motif_id, &"motif_loch_mor_unbinding")
	assert_eq(u4.matched_count, 4)
	assert_eq(u4.total_count, 4)
	assert_eq(matcher.get_buffer_size(), 0)


func test_tap_instead_of_hold_damps_with_zero_lockout_immediate_recovery() -> void:
	var matcher: MotifMatcher = _make_default_matcher()
	var wayfarer: DifficultyConfig = _load_difficulty(WAYFARER_DIFF_PATH)

	# Play Calling Song notes 1 & 2 cleanly, then Tap SOUTH instead of Hold SOUTH
	var _p1: MotifMatcher.MatchOutcome = matcher.push_strum(MotifDefinition.NoteDirection.NORTH, false, 1.0, wayfarer)
	var _p2: MotifMatcher.MatchOutcome = matcher.push_strum(MotifDefinition.NoteDirection.EAST, false, 1.5, wayfarer)
	var bad_tap: MotifMatcher.MatchOutcome = matcher.push_strum(MotifDefinition.NoteDirection.SOUTH, false, 2.0, wayfarer)
	assert_false(bad_tap.matched)
	assert_true(bad_tap.damped, "Tap instead of Hold on note 3 must damp cleanly")
	assert_eq(matcher.get_buffer_size(), 0, "Damp must reset buffer for zero-lockout immediate re-phrasing")

	# Immediately restart on the very next strum (even 0.05s later) -> zero cooldown lockout
	var r1: MotifMatcher.MatchOutcome = matcher.push_strum(MotifDefinition.NoteDirection.NORTH, false, 2.05, wayfarer)
	assert_false(r1.damped)
	assert_eq(r1.progress_motif_id, &"motif_loch_mor_calling")
	assert_eq(r1.matched_count, 1)

	var r2: MotifMatcher.MatchOutcome = matcher.push_strum(MotifDefinition.NoteDirection.EAST, false, 2.55, wayfarer)
	assert_eq(r2.matched_count, 2)
	var r3: MotifMatcher.MatchOutcome = matcher.push_strum(MotifDefinition.NoteDirection.SOUTH, true, 3.15, wayfarer)
	assert_eq(r3.matched_count, 3)
	var r4: MotifMatcher.MatchOutcome = matcher.push_strum(MotifDefinition.NoteDirection.WEST, false, 3.75, wayfarer)
	assert_true(r4.matched, "Immediate recovery after damp must complete Calling Song cleanly")
	assert_eq(r4.matched_motif_id, &"motif_loch_mor_calling")

	# Pivot mid-phrase onto a valid starter note (NORTH hold starts Unbinding Song without damp)
	var _c1: MotifMatcher.MatchOutcome = matcher.push_strum(MotifDefinition.NoteDirection.NORTH, false, 5.0, wayfarer)
	var _c2: MotifMatcher.MatchOutcome = matcher.push_strum(MotifDefinition.NoteDirection.EAST, false, 5.4, wayfarer)
	var pivot: MotifMatcher.MatchOutcome = matcher.push_strum(MotifDefinition.NoteDirection.NORTH, true, 5.9, wayfarer)
	assert_false(pivot.damped, "Breaking phrase with a valid motif starter should start the new motif cleanly")
	assert_eq(pivot.progress_motif_id, &"motif_loch_mor_unbinding")
	assert_eq(pivot.matched_count, 1)


func test_difficulty_config_max_gap_and_min_gap_boundaries() -> void:
	var story: DifficultyConfig = _load_difficulty(STORY_DIFF_PATH)
	var wayfarer: DifficultyConfig = _load_difficulty(WAYFARER_DIFF_PATH)
	var mythic: DifficultyConfig = _load_difficulty(MYTHIC_DIFF_PATH)

	assert_almost_eq(story.max_strum_gap_sec, 3.4, 0.001)
	assert_almost_eq(wayfarer.max_strum_gap_sec, 2.6, 0.001)
	assert_almost_eq(mythic.max_strum_gap_sec, 1.9, 0.001)
	assert_almost_eq(wayfarer.min_strum_gap_sec, 0.12, 0.001)

	# 1. Story (3.4s): gap of 3.4s succeeds; gap of 3.45s breaks phrase cleanly
	var m_story: MotifMatcher = _make_default_matcher()
	var _s1: MotifMatcher.MatchOutcome = m_story.push_strum(MotifDefinition.NoteDirection.NORTH, false, 1.0, story)
	var s2: MotifMatcher.MatchOutcome = m_story.push_strum(MotifDefinition.NoteDirection.EAST, false, 4.4, story)
	assert_eq(s2.matched_count, 2, "Story preset must allow 3.4s inter-note gap")
	var s3: MotifMatcher.MatchOutcome = m_story.push_strum(MotifDefinition.NoteDirection.SOUTH, true, 7.8, story)
	assert_eq(s3.matched_count, 3)
	var s4: MotifMatcher.MatchOutcome = m_story.push_strum(MotifDefinition.NoteDirection.WEST, false, 11.2, story)
	assert_true(s4.matched, "Story preset must complete Calling Song with 3.4s gaps")

	var _sf1: MotifMatcher.MatchOutcome = m_story.push_strum(MotifDefinition.NoteDirection.NORTH, false, 12.0, story)
	var sf2: MotifMatcher.MatchOutcome = m_story.push_strum(MotifDefinition.NoteDirection.EAST, false, 15.45, story)
	assert_true(sf2.damped, "Gap exceeding Story 3.4s must not continue prior phrase")

	# 2. Wayfarer (2.6s): 2.6s matches, 2.9s breaks (even though Story accepts 2.9s)
	var m_way: MotifMatcher = _make_default_matcher()
	var _w1: MotifMatcher.MatchOutcome = m_way.push_strum(MotifDefinition.NoteDirection.NORTH, false, 1.0, wayfarer)
	var w2: MotifMatcher.MatchOutcome = m_way.push_strum(MotifDefinition.NoteDirection.EAST, false, 3.6, wayfarer)
	assert_eq(w2.matched_count, 2, "Wayfarer preset must allow 2.6s inter-note gap")
	var w_fresh: MotifMatcher.MatchOutcome = m_way.push_strum(MotifDefinition.NoteDirection.NORTH, false, 6.5, wayfarer)
	assert_false(w_fresh.damped, "Exceeding max_gap with a starter note must start a fresh phrase cleanly")
	assert_eq(w_fresh.matched_count, 1)
	assert_eq(w_fresh.progress_motif_id, &"motif_loch_mor_calling")

	# 3. Mythic (1.9s): 1.9s matches, 1.95s breaks (even though Wayfarer accepts 1.95s)
	var m_myth: MotifMatcher = _make_default_matcher()
	var _y1: MotifMatcher.MatchOutcome = m_myth.push_strum(MotifDefinition.NoteDirection.NORTH, false, 1.0, mythic)
	var y2: MotifMatcher.MatchOutcome = m_myth.push_strum(MotifDefinition.NoteDirection.EAST, false, 2.9, mythic)
	assert_eq(y2.matched_count, 2, "Mythic preset must allow 1.9s inter-note gap")
	var y3_late: MotifMatcher.MatchOutcome = m_myth.push_strum(MotifDefinition.NoteDirection.SOUTH, true, 4.85, mythic)
	assert_true(y3_late.damped, "Gap of 1.95s must break phrase on Mythic (1.9s max)")

	# 4. Min gap (0.12s): 0.05s is too fast to pair; 0.12s advances cleanly
	var m_min: MotifMatcher = _make_default_matcher()
	var _mn1: MotifMatcher.MatchOutcome = m_min.push_strum(MotifDefinition.NoteDirection.NORTH, false, 1.0, wayfarer)
	var mn2_fast: MotifMatcher.MatchOutcome = m_min.push_strum(MotifDefinition.NoteDirection.EAST, false, 1.05, wayfarer)
	assert_true(mn2_fast.damped, "Gap below min_strum_gap_sec (0.12s) must not chain to previous note")

	var _mn3: MotifMatcher.MatchOutcome = m_min.push_strum(MotifDefinition.NoteDirection.NORTH, false, 2.0, wayfarer)
	var mn4_ok: MotifMatcher.MatchOutcome = m_min.push_strum(MotifDefinition.NoteDirection.EAST, false, 2.12, wayfarer)
	assert_false(mn4_ok.damped)
	assert_eq(mn4_ok.matched_count, 2, "Exact 0.12s min_strum_gap_sec must advance phrase")


func test_ring_buffer_capacity_and_eight_direction_m3_readiness() -> void:
	var wayfarer: DifficultyConfig = _load_difficulty(WAYFARER_DIFF_PATH)

	# Verify all 8 StringName mappings
	assert_eq(MotifMatcher.direction_from_string_name(&"NORTH"), MotifDefinition.NoteDirection.NORTH)
	assert_eq(MotifMatcher.direction_from_string_name(&"EAST"), MotifDefinition.NoteDirection.EAST)
	assert_eq(MotifMatcher.direction_from_string_name(&"SOUTH"), MotifDefinition.NoteDirection.SOUTH)
	assert_eq(MotifMatcher.direction_from_string_name(&"WEST"), MotifDefinition.NoteDirection.WEST)
	assert_eq(MotifMatcher.direction_from_string_name(&"NE"), MotifDefinition.NoteDirection.NE)
	assert_eq(MotifMatcher.direction_from_string_name(&"SE"), MotifDefinition.NoteDirection.SE)
	assert_eq(MotifMatcher.direction_from_string_name(&"SW"), MotifDefinition.NoteDirection.SW)
	assert_eq(MotifMatcher.direction_from_string_name(&"NW"), MotifDefinition.NoteDirection.NW)

	# Verify rolling ring buffer caps at 8 entries (evicts oldest)
	var matcher: MotifMatcher = _make_default_matcher()
	for i: int in range(12):
		var _o: MotifMatcher.MatchOutcome = matcher.push_strum(
			MotifDefinition.NoteDirection.NORTH,
			false,
			float(i) * 0.4,
			wayfarer
		)
	assert_eq(matcher.get_buffer_size(), MotifMatcher.BUFFER_CAPACITY, "Ring buffer must evict oldest past capacity 8")

	# Diagonal motif with requires_eight_dir = false must be rejected by matcher
	var invalid_diag: MotifDefinition = MotifDefinition.new()
	invalid_diag.motif_id = &"motif_invalid_diag"
	invalid_diag.notes = [
		MotifDefinition.NoteDirection.NE,
		MotifDefinition.NoteDirection.SW,
	]
	invalid_diag.note_holds = [false, true]
	invalid_diag.requires_eight_dir = false

	var m_diag: MotifMatcher = MotifMatcher.new()
	m_diag.register_motif(invalid_diag)
	var _id1: MotifMatcher.MatchOutcome = m_diag.push_strum(MotifDefinition.NoteDirection.NE, false, 1.0, wayfarer)
	var id2: MotifMatcher.MatchOutcome = m_diag.push_strum(MotifDefinition.NoteDirection.SW, true, 1.5, wayfarer)
	assert_false(id2.matched, "Diagonal motif without requires_eight_dir=true must not match")

	# Valid M3 8-direction motif with requires_eight_dir = true
	var m3_motif: MotifDefinition = MotifDefinition.new()
	m3_motif.motif_id = &"motif_m3_wind_spiral"
	m3_motif.notes = [
		MotifDefinition.NoteDirection.NE,
		MotifDefinition.NoteDirection.SE,
		MotifDefinition.NoteDirection.SW,
		MotifDefinition.NoteDirection.NW,
	]
	m3_motif.note_holds = [false, true, false, true]
	m3_motif.requires_eight_dir = true

	m_diag.clear_motifs()
	m_diag.clear_buffer()
	m_diag.register_motif(m3_motif)

	var d1: MotifMatcher.MatchOutcome = m_diag.push_strum(MotifDefinition.NoteDirection.NE, false, 1.0, wayfarer)
	assert_eq(d1.matched_count, 1)
	var d2: MotifMatcher.MatchOutcome = m_diag.push_strum(MotifDefinition.NoteDirection.SE, true, 1.5, wayfarer)
	assert_eq(d2.matched_count, 2)
	var d3: MotifMatcher.MatchOutcome = m_diag.push_strum(MotifDefinition.NoteDirection.SW, false, 2.0, wayfarer)
	assert_eq(d3.matched_count, 3)
	var d4: MotifMatcher.MatchOutcome = m_diag.push_strum(MotifDefinition.NoteDirection.NW, true, 2.6, wayfarer)
	assert_true(d4.matched, "8-direction M3 motif must match cleanly")
	assert_eq(d4.matched_motif_id, &"motif_m3_wind_spiral")

	# Disabling eight_dir_enabled gates requires_eight_dir motifs cleanly
	m_diag.eight_dir_enabled = false
	var gated: MotifMatcher.MatchOutcome = m_diag.push_strum(MotifDefinition.NoteDirection.NE, false, 4.0, wayfarer)
	assert_false(gated.matched)
	assert_eq(gated.matched_count, 0)


func test_acoustic_harp_synth_pitches_bus_and_headless_preview() -> void:
	var synth: AcousticHarpSynth = AcousticHarpSynth.new()
	add_child_autofree(synth)

	assert_eq(synth.get_resolved_bus_name(), &"Instrument", "Instrument bus should be resolved from default_bus_layout")
	assert_almost_eq(AcousticHarpSynth.get_pitch_hz(MotifDefinition.NoteDirection.NORTH), 440.0, 0.01)
	assert_almost_eq(AcousticHarpSynth.get_pitch_hz(MotifDefinition.NoteDirection.EAST), 392.0, 0.01)
	assert_almost_eq(AcousticHarpSynth.get_pitch_hz(MotifDefinition.NoteDirection.SOUTH), 329.63, 0.01)
	assert_almost_eq(AcousticHarpSynth.get_pitch_hz(MotifDefinition.NoteDirection.WEST), 293.66, 0.01)
	assert_almost_eq(AcousticHarpSynth.get_pitch_hz(MotifDefinition.NoteDirection.NE), 523.25, 0.01)
	assert_almost_eq(AcousticHarpSynth.get_pitch_hz(MotifDefinition.NoteDirection.SE), 349.23, 0.01)
	assert_almost_eq(AcousticHarpSynth.get_pitch_hz(MotifDefinition.NoteDirection.SW), 261.63, 0.01)
	assert_almost_eq(AcousticHarpSynth.get_pitch_hz(MotifDefinition.NoteDirection.NW), 493.88, 0.01)

	var tap_wav: AudioStreamWAV = synth.get_note_stream(MotifDefinition.NoteDirection.NORTH, false)
	var hold_wav: AudioStreamWAV = synth.get_note_stream(MotifDefinition.NoteDirection.NORTH, true)
	assert_not_null(tap_wav)
	assert_not_null(hold_wav)
	assert_almost_eq(tap_wav.get_length(), AcousticHarpSynth.TAP_DURATION_SEC, 0.02)
	assert_almost_eq(hold_wav.get_length(), AcousticHarpSynth.HOLD_DURATION_SEC, 0.02)

	# Headless-safe playback invocations
	synth.play_note(MotifDefinition.NoteDirection.NORTH, false)
	synth.play_note(MotifDefinition.NoteDirection.SOUTH, true)
	synth.play_damp()
	synth.play_completion_chord()

	var calling: MotifDefinition = _load_motif(CALLING_PATH)
	synth.play_motif_preview(calling)
	assert_true(synth.is_preview_active(), "Preview should queue remaining notes of 4-note motif")
	synth._process(0.5)
	synth._process(0.5)
	synth._process(1.0)
	assert_false(synth.is_preview_active(), "Preview queue should drain cleanly after motif notes play")


func test_braced_instrument_controller_signal_integration() -> void:
	var controller: BracedInstrumentController = BracedInstrumentController.new()
	add_child_autofree(controller)

	assert_not_null(controller.matcher)
	assert_not_null(controller.synth)
	assert_false(controller.is_braced)

	# 1. Strums emitted while NOT braced must be gated out
	EventBus.strum_released.emit(&"NORTH", 0.12, false)
	assert_eq(_progress_events.size(), 0, "Unbraced strum must not emit motif_note_progress")
	assert_eq(_matched_motifs.size(), 0)
	assert_eq(_damped_events.size(), 0)

	# 2. Brace via InputRouter and play Calling Song through EventBus.strum_released
	InputRouter.process_action_state(&"instrument_ready", true)
	assert_true(controller.is_braced)

	controller.advance_clock(0.5)
	EventBus.strum_released.emit(&"NORTH", 0.12, false)
	controller.advance_clock(0.5)
	EventBus.strum_released.emit(&"EAST", 0.15, false)
	controller.advance_clock(0.6)
	EventBus.strum_released.emit(&"SOUTH", 0.42, true)
	controller.advance_clock(0.5)
	EventBus.strum_released.emit(&"WEST", 0.14, false)

	assert_eq(_progress_events.size(), 4)
	assert_eq(_progress_events[0].matched_count, 1)
	assert_eq(_progress_events[2].matched_count, 3)
	assert_eq(_progress_events[3].matched_count, 4)
	assert_eq(_matched_motifs.size(), 1)
	assert_eq(_matched_motifs[0], &"motif_loch_mor_calling")
	assert_eq(_damped_events.size(), 0)

	# 3. Tap-instead-of-Hold mismatch emits EventBus.motif_damped cleanly
	controller.advance_clock(0.5)
	EventBus.strum_released.emit(&"NORTH", 0.12, false)
	controller.advance_clock(0.5)
	EventBus.strum_released.emit(&"EAST", 0.12, false)
	controller.advance_clock(0.5)
	EventBus.strum_released.emit(&"SOUTH", 0.12, false)

	assert_eq(_damped_events.size(), 1)
	assert_eq(_damped_events[0].direction_id, &"SOUTH")
	assert_false(_damped_events[0].is_hold)

	# 4. Unbracing clears partial buffer so re-bracing starts fresh
	controller.advance_clock(0.5)
	EventBus.strum_released.emit(&"NORTH", 0.12, false)
	assert_eq(controller.matcher.get_buffer_size(), 1)
	InputRouter.process_action_state(&"instrument_ready", false)
	assert_false(controller.is_braced)
	assert_eq(controller.matcher.get_buffer_size(), 0, "Exiting braced stance must clear partial phrase buffer")

	# 5. Preview helper works cleanly
	assert_true(controller.preview_motif(&"motif_loch_mor_unbinding"))
	controller.synth.stop_preview()


func test_input_router_tap_hold_duration_cancel_and_release_safety() -> void:
	var controller: BracedInstrumentController = BracedInstrumentController.new()
	add_child_autofree(controller)

	InputRouter.set_replay_mode(true)
	InputRouter.process_action_state(&"instrument_ready", true)

	# 1. Quick Tap (< 0.36s) on NORTH via primary_action_rt
	InputRouter.set_virtual_move(Vector2(0.0, -1.0))
	controller.advance_clock(0.5)
	InputRouter.process_action_state(&"primary_action_rt", true)
	assert_true(InputRouter.is_strum_holding())
	InputRouter.step_timers(0.20)
	InputRouter.process_action_state(&"primary_action_rt", false)

	assert_false(InputRouter.is_strum_holding())
	assert_eq(_strum_released_events.size(), 1)
	assert_eq(_strum_released_events[0].direction_id, &"NORTH")
	assert_almost_eq(_strum_released_events[0].hold_duration_sec, 0.20, 0.001)
	assert_false(_strum_released_events[0].is_hold)

	# 2. Sustained Hold (>= 0.36s) on SOUTH via strum_alt -> emits strum_hold_bloomed once on crossing 0.36s
	var bloom_before: int = controller.hold_bloom_count
	InputRouter.set_virtual_move(Vector2(0.0, 1.0))
	controller.advance_clock(0.5)
	InputRouter.process_action_state(&"strum_alt", true)
	InputRouter.step_timers(0.20)
	assert_eq(controller.hold_bloom_count, bloom_before, "Hold bloom must NOT fire before 0.36 s")
	InputRouter.step_timers(0.22)
	assert_eq(controller.hold_bloom_count, bloom_before + 1, "Hold bloom must fire once upon crossing 0.36 s")
	assert_almost_eq(InputRouter.get_strum_hold_progress(), 1.0, 0.001)
	assert_not_null(controller.synth.get_hold_bloom_stream(MotifDefinition.NoteDirection.SOUTH))
	InputRouter.process_action_state(&"strum_alt", false)

	assert_eq(_strum_released_events.size(), 2)
	assert_eq(_strum_released_events[1].direction_id, &"SOUTH")
	assert_almost_eq(_strum_released_events[1].hold_duration_sec, 0.42, 0.001)
	assert_true(_strum_released_events[1].is_hold)

	# 3. Cancel on Instrument Exit + Release Safety (NO strum_released AND NO tool_apply misfire)
	InputRouter.set_virtual_move(Vector2(1.0, 0.0))
	InputRouter.process_action_state(&"primary_action_rt", true)
	InputRouter.step_timers(0.40)
	assert_true(InputRouter.is_strum_holding())

	# Release LB/Q while RT/LMB is still physically held
	InputRouter.process_action_state(&"instrument_ready", false)
	assert_false(InputRouter.is_strum_holding(), "Exiting Instrument Mode must cancel active strum hold")
	assert_true(InputRouter.is_tool_swallowed(), "Held RT/LMB must be swallowed by release-safety latch")
	assert_eq(_strum_released_events.size(), 2, "Canceling strum on instrument exit must NOT emit strum_released")

	# Release RT/LMB after exit -> still zero strum_released and zero tool_apply misfire
	InputRouter.process_action_state(&"primary_action_rt", false)
	assert_eq(_strum_released_events.size(), 2)
	assert_eq(_tool_apply_count, 0, "Release safety must prevent Guided Tool Application misfire")

	# Wait out 80ms exit grace window -> fresh RT/LMB press outside Instrument Mode fires tool apply
	InputRouter.step_timers(0.12)
	InputRouter.process_action_state(&"primary_action_rt", true)
	InputRouter.process_action_state(&"primary_action_rt", false)
	assert_eq(_tool_apply_count, 1)

	# 4. Cancel on Pause -> clears active strum hold with zero strum_released emission
	InputRouter.process_action_state(&"instrument_ready", true)
	InputRouter.set_virtual_move(Vector2(-1.0, 0.0))
	InputRouter.process_action_state(&"primary_action_rt", true)
	InputRouter.step_timers(0.25)
	assert_true(InputRouter.is_strum_holding())

	EventBus.pause_toggled.emit(true)
	assert_false(InputRouter.is_strum_holding(), "Pause must cancel in-flight strum hold")
	assert_false(InputRouter.is_instrument_ready, "Pause must clear non-toggle instrument_ready")
	InputRouter.process_action_state(&"primary_action_rt", false)
	assert_eq(_strum_released_events.size(), 2, "Releasing RT/LMB after pause cancel must NOT emit strum_released")

	# 5. End-to-end InputRouter -> EventBus.strum_released -> BracedInstrumentController -> motif_matched
	_matched_motifs.clear()
	InputRouter.process_action_state(&"instrument_ready", true)

	# Play Unbinding Song: NORTH(hold), WEST(tap), SOUTH(tap), EAST(hold)
	var e2e_steps: Array[_E2EStep] = [
		_E2EStep.new(Vector2(0.0, -1.0), 0.40),
		_E2EStep.new(Vector2(-1.0, 0.0), 0.14),
		_E2EStep.new(Vector2(0.0, 1.0), 0.15),
		_E2EStep.new(Vector2(1.0, 0.0), 0.45),
	]
	for step: _E2EStep in e2e_steps:
		InputRouter.set_virtual_move(step.move_vec)
		controller.advance_clock(0.30)
		InputRouter.process_action_state(&"primary_action_rt", true)
		InputRouter.step_timers(step.hold_dur)
		controller.advance_clock(step.hold_dur)
		InputRouter.process_action_state(&"primary_action_rt", false)

	assert_eq(_matched_motifs.size(), 1, "End-to-end InputRouter->Controller pipeline must match Unbinding Song")
	assert_eq(_matched_motifs[0], &"motif_loch_mor_unbinding")
	assert_eq(controller.last_spawned_glyph_kind, &"completed", "Completed motif must spawn completion mist-glyph echo")
	assert_gt(controller.spawned_glyph_count, 4, "Every strum must spawn a rising Celtic mist-glyph or ash puff")
