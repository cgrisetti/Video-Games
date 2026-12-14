class_name M0AudioDirector
extends Node

## Lightweight M0 procedural AudioDirector (ADR-005, TECH_DESIGN.md §3.4).
## Generates gentle filtered noise bursts and soft damped tones behind a clean swappable
## cue registry so M1 acoustic .wav stems replace them with zero caller churn.

const SAMPLE_RATE: int = 16000
const CHILLED_BUSES: Array[StringName] = [&"AmbientWind", &"SpatialWorld"]
const GAZE_DUCK_BUSES: Array[StringName] = [&"AmbientWind", &"Foley"]
const GAZE_DUCK_TARGET_DB: float = -7.5

var _cues: Dictionary[StringName, AudioStream] = {}
var _foley_pool: Array[AudioStreamPlayer] = []
var _foley_cursor: int = 0
var _wind_player: AudioStreamPlayer = null
var _hearth_player: AudioStreamPlayer = null
var _hearth_target_db: float = -80.0
var _hearth_current_db: float = -80.0
var _gaze_focus_weight: float = 0.0
var _gaze_duck_current_db: float = 0.0
var _is_chilled_filter_active: bool = false


func _ready() -> void:
	_build_procedural_cues()
	_setup_players()
	if not EventBus.chilled_soaked_changed.is_connected(_on_chilled_soaked_changed):
		var _e1: int = EventBus.chilled_soaked_changed.connect(_on_chilled_soaked_changed)


func _exit_tree() -> void:
	if EventBus.chilled_soaked_changed.is_connected(_on_chilled_soaked_changed):
		EventBus.chilled_soaked_changed.disconnect(_on_chilled_soaked_changed)
	_apply_gaze_duck_db(0.0)


func _process(delta: float) -> void:
	step_gaze_ducking(delta)
	if _hearth_player != null:
		_hearth_current_db = move_toward(_hearth_current_db, _hearth_target_db, 36.0 * delta)
		_hearth_player.volume_db = _hearth_current_db
		if _hearth_current_db > -70.0 and not _hearth_player.playing:
			_hearth_player.play()
		elif _hearth_current_db <= -75.0 and _hearth_player.playing:
			_hearth_player.stop()


func set_gaze_focus_weight(weight: float) -> void:
	_gaze_focus_weight = clampf(weight, 0.0, 1.0)


func step_gaze_ducking(delta: float) -> void:
	var target_db: float = _gaze_focus_weight * GAZE_DUCK_TARGET_DB
	_gaze_duck_current_db = move_toward(_gaze_duck_current_db, target_db, 30.0 * delta)
	_apply_gaze_duck_db(_gaze_duck_current_db)


func get_gaze_duck_db() -> float:
	return _gaze_duck_current_db


func _apply_gaze_duck_db(vol_db: float) -> void:
	for bus_name: StringName in GAZE_DUCK_BUSES:
		var idx: int = AudioServer.get_bus_index(bus_name)
		if idx != -1:
			AudioServer.set_bus_volume_db(idx, vol_db)


## Swappable cue API: M1 .wav stems drop in here with zero code churn.
func set_cue_stream(cue_id: StringName, stream: AudioStream) -> void:
	if stream != null:
		_cues[cue_id] = stream


func get_cue_stream(cue_id: StringName) -> AudioStream:
	if _cues.has(cue_id):
		return _cues[cue_id]
	return null


func play_surface_footstep(surface_id: StringName, profile: SurfaceProfile = null, volume_db: float = -10.0) -> void:
	if profile != null and not profile.footstep_bank.is_empty():
		var bank_stream: AudioStream = profile.footstep_bank[0]
		if bank_stream != null:
			_play_foley_stream(bank_stream, volume_db, randf_range(0.94, 1.06))
			return

	var cue_id: StringName = _surface_to_cue_id(surface_id)
	play_cue(cue_id, volume_db, randf_range(0.93, 1.07))


func play_cue(cue_id: StringName, volume_db: float = -10.0, pitch_scale: float = 1.0) -> void:
	var stream: AudioStream = get_cue_stream(cue_id)
	if stream == null:
		return
	_play_foley_stream(stream, volume_db, pitch_scale)


func set_hearth_warmth_active(active: bool) -> void:
	_hearth_target_db = -14.0 if active else -80.0


func set_chilled_lowpass_enabled(enabled: bool) -> void:
	_is_chilled_filter_active = enabled
	for bus_name: StringName in CHILLED_BUSES:
		var idx: int = AudioServer.get_bus_index(bus_name)
		if idx != -1 and AudioServer.get_bus_effect_count(idx) > 0:
			AudioServer.set_bus_effect_enabled(idx, 0, enabled)


func is_chilled_lowpass_enabled() -> bool:
	return _is_chilled_filter_active


func _on_chilled_soaked_changed(is_chilled: bool) -> void:
	set_chilled_lowpass_enabled(is_chilled)


func _play_foley_stream(stream: AudioStream, volume_db: float, pitch_scale: float) -> void:
	if _foley_pool.is_empty():
		return
	var player: AudioStreamPlayer = _foley_pool[_foley_cursor]
	_foley_cursor = (_foley_cursor + 1) % _foley_pool.size()
	player.stream = stream
	player.volume_db = volume_db
	player.pitch_scale = pitch_scale
	player.play()


func _setup_players() -> void:
	_foley_pool.clear()
	for i: int in range(6):
		var p: AudioStreamPlayer = AudioStreamPlayer.new()
		p.name = "FoleyPool_%d" % i
		p.bus = &"Foley"
		add_child(p)
		_foley_pool.append(p)

	_wind_player = AudioStreamPlayer.new()
	_wind_player.name = "AmbientWindBed"
	_wind_player.bus = &"AmbientWind"
	_wind_player.stream = get_cue_stream(&"ambient_wind_loop")
	_wind_player.volume_db = -22.0
	add_child(_wind_player)
	if not DisplayServer.get_name().contains("headless"):
		_wind_player.play()

	_hearth_player = AudioStreamPlayer.new()
	_hearth_player.name = "HearthWarmthBed"
	_hearth_player.bus = &"HearthWarmth"
	_hearth_player.stream = get_cue_stream(&"hearth_crackle_loop")
	_hearth_player.volume_db = -80.0
	add_child(_hearth_player)


func _surface_to_cue_id(surface_id: StringName) -> StringName:
	match surface_id:
		&"DRY_BASALT":
			return &"step_dry_basalt"
		&"HEATHER_MOOR":
			return &"step_heather_moor"
		&"SHEEP_TRAIL":
			return &"step_sheep_trail"
		&"WET_PEAT":
			return &"step_wet_peat"
		&"LOOSE_SCREE":
			return &"step_loose_scree"
		&"MIRE_MARGIN":
			return &"step_mire_margin"
		&"SURGE_FLOODED":
			return &"step_surge_flooded"
		&"LETHAL_BOG_TARN":
			return &"step_lethal_bog"
	return &"step_dry_basalt"


func _build_procedural_cues() -> void:
	_cues[&"step_dry_basalt"] = _gen_damped_cue(0.065, 340.0, 210.0, 0.35, 0.25, 11)
	_cues[&"step_heather_moor"] = _gen_damped_cue(0.13, 0.0, 0.0, 0.45, 0.18, 22)
	_cues[&"step_sheep_trail"] = _gen_damped_cue(0.08, 175.0, 120.0, 0.30, 0.20, 33)
	_cues[&"step_wet_peat"] = _gen_damped_cue(0.16, 260.0, 115.0, 0.55, 0.14, 44)
	_cues[&"step_loose_scree"] = _gen_damped_cue(0.15, 0.0, 0.0, 0.65, 0.42, 55)
	_cues[&"step_mire_margin"] = _gen_damped_cue(0.22, 210.0, 88.0, 0.65, 0.11, 66)
	_cues[&"step_surge_flooded"] = _gen_damped_cue(0.20, 140.0, 90.0, 0.75, 0.28, 77)
	_cues[&"step_lethal_bog"] = _gen_damped_cue(0.26, 110.0, 62.0, 0.45, 0.08, 88)

	_cues[&"mantle_climb"] = _gen_damped_cue(0.19, 155.0, 195.0, 0.45, 0.16, 101)
	_cues[&"mantle_reject"] = _gen_damped_cue(0.12, 240.0, 170.0, 0.50, 0.34, 102)
	_cues[&"evade_whoosh"] = _gen_damped_cue(0.18, 0.0, 0.0, 0.70, 0.22, 103)
	_cues[&"ward_disrupt"] = _gen_damped_cue(0.24, 165.0, 92.0, 0.55, 0.18, 104)
	_cues[&"exertion_breath"] = _gen_damped_cue(0.32, 0.0, 0.0, 0.45, 0.10, 105)
	_cues[&"vitality_hit"] = _gen_damped_cue(0.22, 98.0, 52.0, 0.35, 0.09, 106)
	_cues[&"surge_shift"] = _gen_damped_cue(0.38, 125.0, 82.0, 0.65, 0.15, 107)
	_cues[&"gaze_hush"] = _gen_damped_cue(0.28, 290.0, 260.0, 0.50, 0.12, 108)
	_cues[&"charcoal_scratch"] = _gen_damped_cue(0.34, 440.0, 520.0, 0.60, 0.34, 109)

	_cues[&"ambient_wind_loop"] = _gen_ambient_loop(1.8, 0.07, false, 201)
	_cues[&"hearth_crackle_loop"] = _gen_ambient_loop(1.4, 0.12, true, 202)
	_cues[&"spatial_clue_hum"] = _gen_spatial_tone_loop(1.6, 146.8, 0.08, 203)
	_cues[&"spatial_tarn_ripple"] = _gen_ambient_loop(1.6, 0.18, true, 204)


func _gen_damped_cue(
	duration_sec: float,
	freq_start: float,
	freq_end: float,
	noise_mix: float,
	lpf_alpha: float,
	seed_val: int
) -> AudioStreamWAV:
	var sample_count: int = maxi(16, int(duration_sec * float(SAMPLE_RATE)))
	var data: PackedByteArray = PackedByteArray()
	data.resize(sample_count * 2)

	var rng: RandomNumberGenerator = RandomNumberGenerator.new()
	rng.seed = seed_val
	var filtered_noise: float = 0.0
	var phase: float = 0.0

	for i: int in range(sample_count):
		var t: float = float(i) / float(sample_count)
		# Gentle sine-attack + exponential decay envelope (no harsh clicks)
		var attack: float = minf(1.0, t / 0.08)
		var decay: float = exp(-4.2 * t)
		var env: float = attack * decay

		var white: float = rng.randf_range(-1.0, 1.0)
		filtered_noise = lerpf(filtered_noise, white, lpf_alpha)

		var tone: float = 0.0
		if freq_start > 0.0:
			var freq: float = lerpf(freq_start, freq_end, t)
			phase += TAU * freq / float(SAMPLE_RATE)
			tone = sin(phase) * (1.0 - noise_mix * 0.65)

		var sample_f: float = clampf((tone + filtered_noise * noise_mix) * env * 0.65, -0.95, 0.95)
		var sample_i16: int = int(sample_f * 32767.0)
		data.encode_s16(i * 2, sample_i16)

	var wav: AudioStreamWAV = AudioStreamWAV.new()
	wav.format = AudioStreamWAV.FORMAT_16_BITS
	wav.mix_rate = SAMPLE_RATE
	wav.stereo = false
	wav.data = data
	return wav


func _gen_ambient_loop(duration_sec: float, lpf_alpha: float, add_embers: bool, seed_val: int) -> AudioStreamWAV:
	var sample_count: int = maxi(64, int(duration_sec * float(SAMPLE_RATE)))
	var raw: PackedFloat32Array = PackedFloat32Array()
	raw.resize(sample_count)

	var rng: RandomNumberGenerator = RandomNumberGenerator.new()
	rng.seed = seed_val
	var lp: float = 0.0
	var lp2: float = 0.0

	for i: int in range(sample_count):
		var white: float = rng.randf_range(-1.0, 1.0)
		lp = lerpf(lp, white, lpf_alpha)
		lp2 = lerpf(lp2, lp, lpf_alpha)
		var val: float = lp2 * 0.85
		if add_embers and rng.randf() < 0.0025:
			val += rng.randf_range(-0.45, 0.45)
		raw[i] = val

	# Short seamless loop crossfade at tail -> head
	var fade_len: int = mini(640, sample_count / 6)
	for j: int in range(fade_len):
		var k: float = float(j) / float(fade_len)
		var tail_idx: int = sample_count - fade_len + j
		raw[tail_idx] = lerpf(raw[tail_idx], raw[j], k)

	var data: PackedByteArray = PackedByteArray()
	data.resize(sample_count * 2)
	for i: int in range(sample_count):
		var sample_i16: int = int(clampf(raw[i] * 0.55, -0.95, 0.95) * 32767.0)
		data.encode_s16(i * 2, sample_i16)

	var wav: AudioStreamWAV = AudioStreamWAV.new()
	wav.format = AudioStreamWAV.FORMAT_16_BITS
	wav.mix_rate = SAMPLE_RATE
	wav.stereo = false
	wav.loop_mode = AudioStreamWAV.LOOP_FORWARD
	wav.loop_begin = 0
	wav.loop_end = sample_count
	wav.data = data
	return wav


func _gen_spatial_tone_loop(duration_sec: float, freq_hz: float, noise_mix: float, seed_val: int) -> AudioStreamWAV:
	var cycles: int = maxi(1, int(roundf(duration_sec * freq_hz)))
	var sample_count: int = maxi(64, int(roundf(float(cycles) * float(SAMPLE_RATE) / freq_hz)))
	var data: PackedByteArray = PackedByteArray()
	data.resize(sample_count * 2)

	var rng: RandomNumberGenerator = RandomNumberGenerator.new()
	rng.seed = seed_val
	var lp: float = 0.0

	for i: int in range(sample_count):
		var t_norm: float = float(i) / float(sample_count)
		var phase: float = TAU * float(cycles) * t_norm
		var breathe: float = 0.72 + 0.28 * sin(TAU * t_norm)
		var white: float = rng.randf_range(-1.0, 1.0)
		lp = lerpf(lp, white, 0.06)
		var sample_f: float = (sin(phase) * 0.55 + sin(phase * 1.5) * 0.20 + lp * noise_mix) * breathe * 0.45
		data.encode_s16(i * 2, int(clampf(sample_f, -0.95, 0.95) * 32767.0))

	var wav: AudioStreamWAV = AudioStreamWAV.new()
	wav.format = AudioStreamWAV.FORMAT_16_BITS
	wav.mix_rate = SAMPLE_RATE
	wav.stereo = false
	wav.loop_mode = AudioStreamWAV.LOOP_FORWARD
	wav.loop_begin = 0
	wav.loop_end = sample_count
	wav.data = data
	return wav
