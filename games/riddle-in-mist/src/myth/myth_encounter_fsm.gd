class_name MythEncounterFSM
extends RefCounted

## Pure, deterministic, headless-testable Kelpie cyclical state machine for Loch Mor (M1.3).

const STATE_DORMANT_INVESTIGATION: StringName = &"DORMANT_INVESTIGATION"
const STATE_UNPREPARED_LURE: StringName = &"UNPREPARED_LURE"
const STATE_THRESHOLD_RECOVERY: StringName = &"THRESHOLD_RECOVERY"
const STATE_CALLING_RITE: StringName = &"CALLING_RITE"
const STATE_SURGE_WAVE: StringName = &"SURGE_WAVE"
const STATE_LULL_APPROACH: StringName = &"LULL_APPROACH"
const STATE_GLAMOUR_BROKEN_OPENING: StringName = &"GLAMOUR_BROKEN_OPENING"
const STATE_RESOLVED_GLEN: StringName = &"RESOLVED_GLEN"

const CALLING_RITE_DURATION_SEC: float = 1.6
const UNPREPARED_LURE_DURATION_SEC: float = 1.8
const THRESHOLD_RECOVERY_DURATION_SEC: float = 6.5
const SHOCKWAVE_TELEGRAPH_SEC: float = 1.15

const SURGE_CREST_START_PROGRESS: float = 0.42
const SURGE_CREST_END_PROGRESS: float = 0.58
const VITALITY_EPSILON: float = 0.001
const TIME_EPSILON: float = 0.0001

signal damage_inflicted(amount_hits: float, reason: StringName)

var config: MythEncounterConfig = null
var difficulty: DifficultyConfig = null
var current_state: StringName = STATE_DORMANT_INVESTIGATION
var forgiveness_tier: int = 3
var glamour_broken: bool = false
var surge_water_y: float = 0.0
var state_elapsed_sec: float = 0.0
var current_phase_duration_sec: float = 0.0
var is_shockwave_telegraphing: bool = false
var shockwave_remaining_sec: float = 0.0
var last_recovery_duration_sec: float = 0.0
var last_recovery_summary: Dictionary = {}
var vitality_hits_remaining: float = 3.0
var ward_disrupt_buffered: bool = false
var last_damage_dealt: float = 0.0

var _surge_crest_resolved_this_wave: bool = false
var _last_player_pos: Vector3 = Vector3.ZERO
var _last_player_yaw: float = 0.0


func configure(p_config: MythEncounterConfig, p_difficulty: DifficultyConfig = null) -> void:
	config = p_config if p_config != null else MythEncounterConfig.new()
	if p_difficulty != null:
		difficulty = p_difficulty
	elif WorldState.difficulty_config != null:
		difficulty = WorldState.difficulty_config
	else:
		difficulty = DifficultyConfig.new()

	vitality_hits_remaining = float(difficulty.max_vitality_hits)
	forgiveness_tier = maxi(0, config.max_forgiveness_tier)
	glamour_broken = false
	surge_water_y = config.surge_base_water_y
	state_elapsed_sec = 0.0
	current_phase_duration_sec = 0.0
	is_shockwave_telegraphing = false
	shockwave_remaining_sec = 0.0
	last_recovery_duration_sec = 0.0
	last_recovery_summary = {}
	ward_disrupt_buffered = false
	last_damage_dealt = 0.0
	_surge_crest_resolved_this_wave = false
	current_state = STATE_RESOLVED_GLEN if WorldState.is_domain_resolved(config.domain_id) else STATE_DORMANT_INVESTIGATION


func reset_encounter(preserve_resolved: bool = false) -> void:
	_ensure_initialized()
	vitality_hits_remaining = float(difficulty.max_vitality_hits)
	forgiveness_tier = maxi(0, config.max_forgiveness_tier)
	glamour_broken = false
	is_shockwave_telegraphing = false
	shockwave_remaining_sec = 0.0
	ward_disrupt_buffered = false
	last_damage_dealt = 0.0
	_surge_crest_resolved_this_wave = false

	var prev_water_y: float = surge_water_y
	surge_water_y = config.surge_base_water_y
	if not is_equal_approx(prev_water_y, surge_water_y):
		EventBus.myth_surge_water_changed.emit(config.domain_id, surge_water_y)

	var target_state: StringName = STATE_DORMANT_INVESTIGATION
	if preserve_resolved and WorldState.is_domain_resolved(config.domain_id):
		target_state = STATE_RESOLVED_GLEN
	if current_state != target_state:
		_transition_to(target_state)
	else:
		state_elapsed_sec = 0.0
		current_phase_duration_sec = 0.0


func get_opening_duration_sec(tier: int = -1) -> float:
	_ensure_initialized()
	var max_tier: int = maxi(0, config.max_forgiveness_tier)
	var effective_tier: int = forgiveness_tier if tier < 0 else tier
	effective_tier = clampi(effective_tier, 0, max_tier)

	if max_tier == 0:
		return difficulty.base_unbinding_window_sec

	var floor_ratio: float = clampf(difficulty.forgiveness_floor_ratio, 0.1, 1.0)
	var norm_t: float = float(effective_tier) / float(max_tier)
	var mult_count: int = config.forgiveness_tier_multipliers.size()
	if mult_count >= 2 and effective_tier < mult_count:
		var cfg_min: float = config.forgiveness_tier_multipliers[0]
		var cfg_max_idx: int = mini(max_tier, mult_count - 1)
		var cfg_max: float = config.forgiveness_tier_multipliers[cfg_max_idx]
		var raw_mult: float = config.forgiveness_tier_multipliers[effective_tier]
		if cfg_max > cfg_min:
			norm_t = clampf((raw_mult - cfg_min) / (cfg_max - cfg_min), 0.0, 1.0)

	var scaled_mult: float = lerpf(floor_ratio, 1.0, norm_t)
	return difficulty.base_unbinding_window_sec * scaled_mult


func get_surge_duration_sec() -> float:
	_ensure_initialized()
	var lost_tiers: int = maxi(0, config.max_forgiveness_tier - forgiveness_tier)
	var speed_factor: float = maxf(0.25, difficulty.surge_speed_mult * (1.0 + float(lost_tiers) * 0.08))
	return config.surge_wave_duration_sec / speed_factor


func is_hazard_active() -> bool:
	return (
		current_state == STATE_UNPREPARED_LURE
		or current_state == STATE_CALLING_RITE
		or current_state == STATE_SURGE_WAVE
		or current_state == STATE_LULL_APPROACH
		or current_state == STATE_GLAMOUR_BROKEN_OPENING
	)


func on_entered_lethal_tarn() -> bool:
	_ensure_initialized()
	if current_state == STATE_DORMANT_INVESTIGATION:
		_transition_to(STATE_UNPREPARED_LURE)
		return true
	if (
		current_state == STATE_CALLING_RITE
		or current_state == STATE_SURGE_WAVE
		or current_state == STATE_LULL_APPROACH
		or current_state == STATE_GLAMOUR_BROKEN_OPENING
	):
		_enter_threshold_recovery()
		return true
	return false


func on_motif_matched(
	motif_id: StringName,
	standing_on_dry_basalt: bool,
	player_pos: Vector3 = Vector3.ZERO,
	player_yaw: float = 0.0
) -> bool:
	_ensure_initialized()
	if motif_id == &"" or not standing_on_dry_basalt:
		return false

	if (
		current_state == STATE_DORMANT_INVESTIGATION
		and config.calling_motif != null
		and motif_id == config.calling_motif.motif_id
	):
		_transition_to(STATE_CALLING_RITE)
		return true

	if (
		current_state == STATE_GLAMOUR_BROKEN_OPENING
		and config.unbinding_motif != null
		and motif_id == config.unbinding_motif.motif_id
		and not WorldState.is_domain_resolved(config.domain_id)
	):
		is_shockwave_telegraphing = false
		shockwave_remaining_sec = 0.0
		ward_disrupt_buffered = false
		_surge_crest_resolved_this_wave = false
		surge_water_y = config.surge_base_water_y
		EventBus.myth_surge_water_changed.emit(config.domain_id, surge_water_y)
		WorldState.mark_domain_resolved(config.domain_id, true)
		var milestone_id: String = "%s_resolved" % String(config.domain_id) if config.domain_id != &"" else "loch_mor_resolved"
		var _saved: bool = SaveCoordinator.save_milestone(milestone_id, player_pos, player_yaw)
		_transition_to(STATE_RESOLVED_GLEN)
		EventBus.folio_notification_requested.emit("Glen Unbound", "Loch Mór reflects true sky once more.")
		return true

	return false


func on_guided_tool_applied(item_id: StringName, succeeded: bool) -> bool:
	_ensure_initialized()
	if current_state != STATE_LULL_APPROACH:
		return false
	if not succeeded or item_id != config.required_tool_item_id:
		return false

	glamour_broken = true
	_transition_to(STATE_GLAMOUR_BROKEN_OPENING)
	EventBus.myth_forgiveness_changed.emit(config.myth_id, forgiveness_tier, current_phase_duration_sec)
	return true


func on_ward_disrupt() -> bool:
	_ensure_initialized()
	if current_state == STATE_SURGE_WAVE:
		ward_disrupt_buffered = true
		return true
	if current_state == STATE_LULL_APPROACH:
		_transition_to(STATE_SURGE_WAVE)
		ward_disrupt_buffered = true
		return true
	return false


func on_perimeter_disengage() -> bool:
	_ensure_initialized()
	if (
		current_state != STATE_CALLING_RITE
		and current_state != STATE_SURGE_WAVE
		and current_state != STATE_LULL_APPROACH
		and current_state != STATE_GLAMOUR_BROKEN_OPENING
	):
		return false

	forgiveness_tier = maxi(0, config.max_forgiveness_tier)
	glamour_broken = false
	is_shockwave_telegraphing = false
	shockwave_remaining_sec = 0.0
	ward_disrupt_buffered = false
	_surge_crest_resolved_this_wave = false
	vitality_hits_remaining = float(difficulty.max_vitality_hits)
	var _refunded: Dictionary = WorldState.refund_spent_rite_items(config.domain_id)
	surge_water_y = config.surge_base_water_y
	EventBus.myth_surge_water_changed.emit(config.domain_id, surge_water_y)
	_transition_to(STATE_DORMANT_INVESTIGATION)
	return true


func on_vitality_depleted() -> bool:
	_ensure_initialized()
	if not is_hazard_active():
		return false
	_enter_threshold_recovery()
	return true


func step(
	delta: float,
	is_player_on_flooded_rim: bool = false,
	is_player_evade_invulnerable: bool = false,
	is_player_behind_safe_cover: bool = false,
	player_pos: Vector3 = Vector3.ZERO,
	player_yaw: float = 0.0
) -> void:
	_ensure_initialized()
	if delta <= 0.0:
		return

	_last_player_pos = player_pos
	_last_player_yaw = player_yaw

	match current_state:
		STATE_UNPREPARED_LURE:
			state_elapsed_sec += delta
			if state_elapsed_sec + TIME_EPSILON >= UNPREPARED_LURE_DURATION_SEC:
				_enter_threshold_recovery()

		STATE_THRESHOLD_RECOVERY:
			state_elapsed_sec += delta
			if state_elapsed_sec + TIME_EPSILON >= THRESHOLD_RECOVERY_DURATION_SEC:
				last_recovery_duration_sec = state_elapsed_sec
				vitality_hits_remaining = float(difficulty.max_vitality_hits)
				_transition_to(STATE_DORMANT_INVESTIGATION)

		STATE_CALLING_RITE:
			state_elapsed_sec += delta
			if state_elapsed_sec + TIME_EPSILON >= CALLING_RITE_DURATION_SEC:
				_transition_to(STATE_SURGE_WAVE)

		STATE_SURGE_WAVE:
			_step_surge_wave(delta, is_player_on_flooded_rim, is_player_evade_invulnerable)

		STATE_LULL_APPROACH:
			state_elapsed_sec += delta
			if state_elapsed_sec + TIME_EPSILON >= current_phase_duration_sec:
				_transition_to(STATE_SURGE_WAVE)

		STATE_GLAMOUR_BROKEN_OPENING:
			_step_glamour_broken_opening(delta, is_player_evade_invulnerable, is_player_behind_safe_cover)

		_:
			pass


func _step_surge_wave(
	delta: float,
	is_player_on_flooded_rim: bool,
	is_player_evade_invulnerable: bool
) -> void:
	state_elapsed_sec += delta
	var duration: float = maxf(0.01, current_phase_duration_sec)
	var progress: float = clampf(state_elapsed_sec / duration, 0.0, 1.0)

	if progress >= 1.0 or state_elapsed_sec + TIME_EPSILON >= duration:
		surge_water_y = config.surge_base_water_y
		EventBus.myth_surge_water_changed.emit(config.domain_id, surge_water_y)
		if glamour_broken:
			_transition_to(STATE_GLAMOUR_BROKEN_OPENING)
		else:
			_transition_to(STATE_LULL_APPROACH)
		return

	surge_water_y = lerpf(config.surge_base_water_y, config.surge_peak_water_y, sin(progress * PI))
	EventBus.myth_surge_water_changed.emit(config.domain_id, surge_water_y)

	if (
		not _surge_crest_resolved_this_wave
		and progress >= SURGE_CREST_START_PROGRESS
		and progress <= SURGE_CREST_END_PROGRESS
		and is_player_on_flooded_rim
	):
		_surge_crest_resolved_this_wave = true
		if ward_disrupt_buffered or is_player_evade_invulnerable:
			ward_disrupt_buffered = false
		else:
			_apply_damage(1.0 * difficulty.incoming_damage_mult, &"surge_crest")


func _step_glamour_broken_opening(
	delta: float,
	is_player_evade_invulnerable: bool,
	is_player_behind_safe_cover: bool
) -> void:
	if not is_shockwave_telegraphing:
		state_elapsed_sec += delta
		if state_elapsed_sec + TIME_EPSILON >= current_phase_duration_sec:
			forgiveness_tier = maxi(0, forgiveness_tier - 1)
			EventBus.myth_forgiveness_changed.emit(config.myth_id, forgiveness_tier, get_opening_duration_sec())
			is_shockwave_telegraphing = true
			shockwave_remaining_sec = SHOCKWAVE_TELEGRAPH_SEC
			EventBus.myth_shockwave_telegraphed.emit(config.myth_id, SHOCKWAVE_TELEGRAPH_SEC)
		return

	state_elapsed_sec += delta
	shockwave_remaining_sec = maxf(0.0, shockwave_remaining_sec - delta)
	if shockwave_remaining_sec <= TIME_EPSILON:
		is_shockwave_telegraphing = false
		shockwave_remaining_sec = 0.0
		var evaded: bool = is_player_evade_invulnerable or is_player_behind_safe_cover
		EventBus.myth_shockwave_resolved.emit(config.myth_id, evaded)
		if not evaded:
			_apply_damage(1.0 * difficulty.incoming_damage_mult, &"shockwave_backlash")
			if current_state == STATE_THRESHOLD_RECOVERY:
				return
		_transition_to(STATE_SURGE_WAVE)


func _apply_damage(amount_hits: float, reason: StringName) -> void:
	var dealt: float = maxf(0.0, amount_hits)
	last_damage_dealt = dealt
	vitality_hits_remaining = maxf(0.0, vitality_hits_remaining - dealt)
	damage_inflicted.emit(dealt, reason)
	if vitality_hits_remaining <= VITALITY_EPSILON:
		_enter_threshold_recovery()


func _enter_threshold_recovery() -> void:
	is_shockwave_telegraphing = false
	shockwave_remaining_sec = 0.0
	ward_disrupt_buffered = false
	_surge_crest_resolved_this_wave = false
	glamour_broken = false
	forgiveness_tier = maxi(0, config.max_forgiveness_tier)
	surge_water_y = config.surge_base_water_y
	EventBus.myth_surge_water_changed.emit(config.domain_id, surge_water_y)
	_transition_to(STATE_THRESHOLD_RECOVERY)
	last_recovery_summary = SaveCoordinator.execute_threshold_recovery(config.domain_id, config.failure_clue_entry_id)


func _transition_to(next_state: StringName) -> void:
	var prev_state: StringName = current_state
	current_state = next_state
	state_elapsed_sec = 0.0

	match next_state:
		STATE_DORMANT_INVESTIGATION:
			current_phase_duration_sec = 0.0
		STATE_UNPREPARED_LURE:
			current_phase_duration_sec = UNPREPARED_LURE_DURATION_SEC
		STATE_THRESHOLD_RECOVERY:
			current_phase_duration_sec = THRESHOLD_RECOVERY_DURATION_SEC
		STATE_CALLING_RITE:
			current_phase_duration_sec = CALLING_RITE_DURATION_SEC
		STATE_SURGE_WAVE:
			current_phase_duration_sec = get_surge_duration_sec()
			_surge_crest_resolved_this_wave = false
			ward_disrupt_buffered = false
			surge_water_y = config.surge_base_water_y
		STATE_LULL_APPROACH:
			current_phase_duration_sec = config.lull_approach_duration_sec
		STATE_GLAMOUR_BROKEN_OPENING:
			current_phase_duration_sec = get_opening_duration_sec()
			is_shockwave_telegraphing = false
			shockwave_remaining_sec = 0.0
		STATE_RESOLVED_GLEN:
			current_phase_duration_sec = 0.0
		_:
			current_phase_duration_sec = 0.0

	if prev_state != next_state:
		EventBus.myth_state_changed.emit(config.myth_id, prev_state, next_state)


func _ensure_initialized() -> void:
	if config == null:
		config = MythEncounterConfig.new()
	if difficulty == null:
		if WorldState.difficulty_config != null:
			difficulty = WorldState.difficulty_config
		else:
			difficulty = DifficultyConfig.new()
