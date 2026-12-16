class_name AcousticHarpSynth
extends Node

## Procedural folk harp synthesizer routed to the "Instrument" audio bus (fallback "Master").
## Synthesizes D-Dorian 4-dir + 8-dir plucked Tap (~0.42 s) and sustained echoing Hold (~1.55 s)
## AudioStreamWAV notes, soft palm-muted damp cues, harmonic completion chords, and motif previews.

const SAMPLE_RATE: int = 22050
const INSTRUMENT_BUS: StringName = &"Instrument"
const FALLBACK_BUS: StringName = &"Master"
const VOICE_POOL_SIZE: int = 8

const TAP_DURATION_SEC: float = 0.42
const HOLD_DURATION_SEC: float = 1.55
const HOLD_BLOOM_DURATION_SEC: float = 1.25
const DAMP_DURATION_SEC: float = 0.16
const COMPLETION_CHORD_DURATION_SEC: float = 1.85
const SONG_CYCLE_CUE_DURATION_SEC: float = 0.42

const PREVIEW_TAP_GAP_SEC: float = 0.42
const PREVIEW_HOLD_GAP_SEC: float = 0.85

const PITCH_NORTH_HZ: float = 440.0   # A4
const PITCH_EAST_HZ: float = 392.0    # G4
const PITCH_SOUTH_HZ: float = 329.63  # E4
const PITCH_WEST_HZ: float = 293.66   # D4
const PITCH_NE_HZ: float = 523.25     # C5
const PITCH_SE_HZ: float = 349.23     # F4
const PITCH_SW_HZ: float = 261.63     # C4
const PITCH_NW_HZ: float = 493.88     # B4


class _PreviewStep:
	var direction: MotifDefinition.NoteDirection = MotifDefinition.NoteDirection.NORTH
	var is_hold: bool = false
	var delay_after_sec: float = PREVIEW_TAP_GAP_SEC

	func _init(
		p_direction: MotifDefinition.NoteDirection,
		p_is_hold: bool,
		p_delay_after_sec: float
	) -> void:
		direction = p_direction
		is_hold = p_is_hold
		delay_after_sec = p_delay_after_sec


var _resolved_bus: StringName = FALLBACK_BUS
var _voice_pool: Array[AudioStreamPlayer] = []
var _voice_cursor: int = 0
var _tap_streams: Dictionary[int, AudioStreamWAV] = {}
var _hold_streams: Dictionary[int, AudioStreamWAV] = {}
var _hold_bloom_streams: Dictionary[int, AudioStreamWAV] = {}
var _damp_stream: AudioStreamWAV = null
var _completion_chord_stream: AudioStreamWAV = null
var _song_cycle_stream: AudioStreamWAV = null
var _initialized_streams: bool = false

var _preview_queue: Array[_PreviewStep] = []
var _preview_timer_sec: float = 0.0


func _ready() -> void:
	_resolved_bus = _resolve_bus_name()
	_ensure_streams()
	_setup_voice_pool()


func _exit_tree() -> void:
	stop_preview()


func _process(delta: float) -> void:
	if _preview_queue.is_empty():
		return
	_preview_timer_sec -= maxf(0.0, delta)
	if _preview_timer_sec <= 0.0:
		var next_step: _PreviewStep = _preview_queue[0]
		_preview_queue.remove_at(0)
		play_note(next_step.direction, next_step.is_hold)
		_preview_timer_sec = next_step.delay_after_sec


static func get_pitch_hz(dir: MotifDefinition.NoteDirection) -> float:
	match dir:
		MotifDefinition.NoteDirection.NORTH:
			return PITCH_NORTH_HZ
		MotifDefinition.NoteDirection.EAST:
			return PITCH_EAST_HZ
		MotifDefinition.NoteDirection.SOUTH:
			return PITCH_SOUTH_HZ
		MotifDefinition.NoteDirection.WEST:
			return PITCH_WEST_HZ
		MotifDefinition.NoteDirection.NE:
			return PITCH_NE_HZ
		MotifDefinition.NoteDirection.SE:
			return PITCH_SE_HZ
		MotifDefinition.NoteDirection.SW:
			return PITCH_SW_HZ
		MotifDefinition.NoteDirection.NW:
			return PITCH_NW_HZ
	return PITCH_NORTH_HZ


func get_resolved_bus_name() -> StringName:
	_resolved_bus = _resolve_bus_name()
	return _resolved_bus


func get_note_stream(dir: MotifDefinition.NoteDirection, is_hold: bool) -> AudioStreamWAV:
	_ensure_streams()
	var key: int = int(dir)
	if is_hold:
		if _hold_streams.has(key):
			return _hold_streams[key]
	else:
		if _tap_streams.has(key):
			return _tap_streams[key]
	return null


func play_note(dir: MotifDefinition.NoteDirection, is_hold: bool, volume_db: float = -4.0) -> void:
	_ensure_streams()
	var stream: AudioStreamWAV = get_note_stream(dir, is_hold)
	if stream == null:
		return
	_play_stream(stream, volume_db, 1.0)


func get_hold_bloom_stream(dir: MotifDefinition.NoteDirection) -> AudioStreamWAV:
	_ensure_streams()
	var key: int = int(dir)
	if _hold_bloom_streams.has(key):
		return _hold_bloom_streams[key]
	return null


func play_hold_bloom(dir: MotifDefinition.NoteDirection, volume_db: float = -3.0) -> void:
	_ensure_streams()
	var stream: AudioStreamWAV = get_hold_bloom_stream(dir)
	if stream == null:
		return
	_play_stream(stream, volume_db, 1.0)


func play_damp(volume_db: float = -8.0) -> void:
	_ensure_streams()
	if _damp_stream == null:
		return
	_play_stream(_damp_stream, volume_db, 1.0)


func play_completion_chord(volume_db: float = -5.0) -> void:
	_ensure_streams()
	if _completion_chord_stream == null:
		return
	_play_stream(_completion_chord_stream, volume_db, 1.0)


func get_song_cycle_stream() -> AudioStreamWAV:
	_ensure_streams()
	return _song_cycle_stream


func play_song_cycle_cue(volume_db: float = -7.5) -> void:
	_ensure_streams()
	if _song_cycle_stream == null:
		return
	_play_stream(_song_cycle_stream, volume_db, 1.0)


func play_motif_preview(motif: MotifDefinition) -> void:
	stop_preview()
	if motif == null or not motif.is_valid_sequence():
		return
	_ensure_streams()
	var count: int = motif.notes.size()
	for i: int in range(count):
		var dir: MotifDefinition.NoteDirection = motif.notes[i]
		var hold: bool = motif.note_holds[i]
		var delay_after: float = PREVIEW_HOLD_GAP_SEC if hold else PREVIEW_TAP_GAP_SEC
		if i == 0:
			play_note(dir, hold)
			_preview_timer_sec = delay_after
		else:
			_preview_queue.append(_PreviewStep.new(dir, hold, delay_after))


func stop_preview() -> void:
	_preview_queue.clear()
	_preview_timer_sec = 0.0


func is_preview_active() -> bool:
	return not _preview_queue.is_empty()


func _resolve_bus_name() -> StringName:
	if AudioServer.get_bus_index(INSTRUMENT_BUS) != -1:
		return INSTRUMENT_BUS
	return FALLBACK_BUS


func _setup_voice_pool() -> void:
	_voice_pool.clear()
	for i: int in range(VOICE_POOL_SIZE):
		var player: AudioStreamPlayer = AudioStreamPlayer.new()
		player.name = "HarpVoice_%d" % i
		player.bus = _resolved_bus
		add_child(player)
		_voice_pool.append(player)


func _play_stream(stream: AudioStream, volume_db: float, pitch_scale: float) -> void:
	if not is_inside_tree() or _voice_pool.is_empty():
		return
	var player: AudioStreamPlayer = _voice_pool[_voice_cursor]
	_voice_cursor = (_voice_cursor + 1) % _voice_pool.size()
	if not player.is_inside_tree():
		return
	player.bus = _resolve_bus_name()
	player.stream = stream
	player.volume_db = volume_db
	player.pitch_scale = pitch_scale
	player.play()


func _ensure_streams() -> void:
	if _initialized_streams:
		return
	_initialized_streams = true

	var all_dirs: Array[MotifDefinition.NoteDirection] = [
		MotifDefinition.NoteDirection.NORTH,
		MotifDefinition.NoteDirection.EAST,
		MotifDefinition.NoteDirection.SOUTH,
		MotifDefinition.NoteDirection.WEST,
		MotifDefinition.NoteDirection.NE,
		MotifDefinition.NoteDirection.SE,
		MotifDefinition.NoteDirection.SW,
		MotifDefinition.NoteDirection.NW,
	]
	for dir: MotifDefinition.NoteDirection in all_dirs:
		var freq: float = get_pitch_hz(dir)
		var key: int = int(dir)
		_tap_streams[key] = _generate_harp_note(freq, false, 300 + key * 2)
		_hold_streams[key] = _generate_harp_note(freq, true, 301 + key * 2)
		_hold_bloom_streams[key] = _generate_hold_bloom(freq, 500 + key)

	_damp_stream = _generate_damp_cue(401)
	_completion_chord_stream = _generate_completion_chord(402)
	_song_cycle_stream = _generate_song_cycle_cue(403)


func _generate_harp_note(freq_hz: float, is_hold: bool, seed_val: int) -> AudioStreamWAV:
	var duration_sec: float = HOLD_DURATION_SEC if is_hold else TAP_DURATION_SEC
	var sample_count: int = maxi(64, int(roundf(duration_sec * float(SAMPLE_RATE))))
	var data: PackedByteArray = PackedByteArray()
	data.resize(sample_count * 2)

	var rng: RandomNumberGenerator = RandomNumberGenerator.new()
	rng.seed = seed_val
	var pluck_lp: float = 0.0
	var attack_sec: float = 0.006 if is_hold else 0.0035
	var tail_fade_sec: float = 0.06 if is_hold else 0.025
	var base_decay: float = 2.05 if is_hold else 7.6

	for i: int in range(sample_count):
		var t: float = float(i) / float(SAMPLE_RATE)
		var attack: float = minf(1.0, t / attack_sec)
		var tail_remaining: float = duration_sec - t
		var tail_fade: float = clampf(tail_remaining / tail_fade_sec, 0.0, 1.0)

		var env_h1: float = exp(-base_decay * t)
		var env_h2: float = exp(-(base_decay * 1.65) * t)
		var env_h3: float = exp(-(base_decay * 2.75) * t)
		var env_h4: float = exp(-(base_decay * 4.2) * t)

		var phase: float = TAU * freq_hz * t
		var body: float = (
			sin(phase) * 0.56 * env_h1
			+ sin(phase * 2.0) * 0.25 * env_h2
			+ sin(phase * 3.0) * 0.11 * env_h3
			+ sin(phase * 4.0) * 0.06 * env_h4
		)

		if is_hold:
			# Warm sympathetic wire-harp shimmer + soft octave echo swell
			var shimmer_env: float = exp(-1.55 * t) * clampf(t / 0.12, 0.0, 1.0)
			var chorus: float = sin(TAU * (freq_hz * 1.0028) * t) * 0.14 * shimmer_env
			var octave_bloom: float = sin(TAU * (freq_hz * 2.0) * t + 0.35) * 0.10 * shimmer_env
			var fifth_bloom: float = sin(TAU * (freq_hz * 1.5) * t) * 0.06 * shimmer_env
			body += chorus + octave_bloom + fifth_bloom

		# Crisp finger-on-string pluck transient during the first ~14ms
		var pluck_env: float = exp(-180.0 * t)
		var white: float = rng.randf_range(-1.0, 1.0)
		pluck_lp = lerpf(pluck_lp, white, 0.28)
		var pluck_gain: float = 0.22 if not is_hold else 0.16
		var sample_f: float = (body + pluck_lp * pluck_env * pluck_gain) * attack * tail_fade * 0.85

		var sample_i16: int = int(clampf(sample_f, -0.95, 0.95) * 32767.0)
		data.encode_s16(i * 2, sample_i16)

	return _build_wav(data)


func _generate_hold_bloom(freq_hz: float, seed_val: int) -> AudioStreamWAV:
	# Sympathetic Celtic wire-harp harmonic swell when a held strum crosses 0.36 s:
	# airy fifth + octave shimmer with gentle vibrato so the player hears the exact Hold lock-in.
	var sample_count: int = maxi(64, int(roundf(HOLD_BLOOM_DURATION_SEC * float(SAMPLE_RATE))))
	var data: PackedByteArray = PackedByteArray()
	data.resize(sample_count * 2)

	var rng: RandomNumberGenerator = RandomNumberGenerator.new()
	rng.seed = seed_val
	var air_lp: float = 0.0

	for i: int in range(sample_count):
		var t: float = float(i) / float(SAMPLE_RATE)
		var swell: float = clampf(t / 0.075, 0.0, 1.0)
		var decay: float = exp(-2.15 * t)
		var tail_fade: float = clampf((HOLD_BLOOM_DURATION_SEC - t) / 0.12, 0.0, 1.0)
		var shimmer_mod: float = 0.88 + 0.12 * sin(TAU * 5.2 * t)

		var p_fund: float = TAU * freq_hz * t
		var p_fifth: float = TAU * (freq_hz * 1.5) * t
		var p_oct: float = TAU * (freq_hz * 2.0) * t
		var p_chorus: float = TAU * (freq_hz * 2.004) * t

		var white: float = rng.randf_range(-1.0, 1.0)
		air_lp = lerpf(air_lp, white, 0.08)

		var voice: float = (
			sin(p_fund) * 0.36
			+ sin(p_fifth) * 0.28
			+ sin(p_oct) * 0.24
			+ sin(p_chorus) * 0.14
			+ air_lp * 0.07 * exp(-4.5 * t)
		)
		var sample_f: float = voice * swell * decay * tail_fade * shimmer_mod * 0.85
		data.encode_s16(i * 2, int(clampf(sample_f, -0.95, 0.95) * 32767.0))

	return _build_wav(data)


func _generate_damp_cue(seed_val: int) -> AudioStreamWAV:
	var sample_count: int = maxi(64, int(roundf(DAMP_DURATION_SEC * float(SAMPLE_RATE))))
	var data: PackedByteArray = PackedByteArray()
	data.resize(sample_count * 2)

	var rng: RandomNumberGenerator = RandomNumberGenerator.new()
	rng.seed = seed_val
	var lp: float = 0.0
	var phase: float = 0.0

	for i: int in range(sample_count):
		var t: float = float(i) / float(SAMPLE_RATE)
		var t_norm: float = float(i) / float(sample_count)
		var attack: float = minf(1.0, t / 0.005)
		var decay: float = exp(-22.0 * t)
		var tail_fade: float = clampf((DAMP_DURATION_SEC - t) / 0.02, 0.0, 1.0)

		var freq: float = lerpf(156.0, 108.0, t_norm)
		phase += TAU * freq / float(SAMPLE_RATE)
		var muted_string: float = sin(phase) * 0.42 + sin(phase * 1.97) * 0.12

		var white: float = rng.randf_range(-1.0, 1.0)
		lp = lerpf(lp, white, 0.16)
		var sample_f: float = (muted_string + lp * 0.45) * attack * decay * tail_fade * 0.72
		data.encode_s16(i * 2, int(clampf(sample_f, -0.95, 0.95) * 32767.0))

	return _build_wav(data)


func _generate_completion_chord(seed_val: int) -> AudioStreamWAV:
	var sample_count: int = maxi(64, int(roundf(COMPLETION_CHORD_DURATION_SEC * float(SAMPLE_RATE))))
	var data: PackedByteArray = PackedByteArray()
	data.resize(sample_count * 2)

	var chord_freqs: Array[float] = [293.66, 440.0, 587.33, 659.25]  # D4, A4, D5, E5 (D-Dorian open resonance)
	var chord_delays: Array[float] = [0.0, 0.055, 0.11, 0.165]
	var chord_gains: Array[float] = [0.34, 0.30, 0.24, 0.18]

	var rng: RandomNumberGenerator = RandomNumberGenerator.new()
	rng.seed = seed_val
	var lp: float = 0.0

	for i: int in range(sample_count):
		var t: float = float(i) / float(SAMPLE_RATE)
		var mix: float = 0.0
		var white: float = rng.randf_range(-1.0, 1.0)
		lp = lerpf(lp, white, 0.22)

		for n: int in range(chord_freqs.size()):
			var local_t: float = t - chord_delays[n]
			if local_t < 0.0:
				continue
			var freq: float = chord_freqs[n]
			var attack: float = minf(1.0, local_t / 0.008)
			var env: float = exp(-1.85 * local_t)
			var overtone_env: float = exp(-3.4 * local_t)
			var pluck: float = exp(-160.0 * local_t) * lp * 0.12
			var p: float = TAU * freq * local_t
			var tone: float = (
				sin(p) * 0.65 * env
				+ sin(p * 2.0) * 0.24 * overtone_env
				+ sin(p * 1.0022) * 0.12 * env
				+ pluck
			)
			mix += tone * attack * chord_gains[n]

		var tail_fade: float = clampf((COMPLETION_CHORD_DURATION_SEC - t) / 0.08, 0.0, 1.0)
		var sample_f: float = mix * tail_fade * 0.90
		data.encode_s16(i * 2, int(clampf(sample_f, -0.95, 0.95) * 32767.0))

	return _build_wav(data)


func _generate_song_cycle_cue(seed_val: int) -> AudioStreamWAV:
	# Gentle 2-note ascending D-Dorian fifth harmonic rustle (D5 -> A5) with soft papery air transient.
	var sample_count: int = maxi(64, int(roundf(SONG_CYCLE_CUE_DURATION_SEC * float(SAMPLE_RATE))))
	var data: PackedByteArray = PackedByteArray()
	data.resize(sample_count * 2)

	var note_freqs: Array[float] = [587.33, 880.0]  # D5 -> A5 soft ascending fifth
	var note_delays: Array[float] = [0.0, 0.075]
	var note_gains: Array[float] = [0.46, 0.40]

	var rng: RandomNumberGenerator = RandomNumberGenerator.new()
	rng.seed = seed_val
	var rustle_lp: float = 0.0

	for i: int in range(sample_count):
		var t: float = float(i) / float(SAMPLE_RATE)
		var white: float = rng.randf_range(-1.0, 1.0)
		rustle_lp = lerpf(rustle_lp, white, 0.18)

		var mix: float = 0.0
		for n: int in range(note_freqs.size()):
			var local_t: float = t - note_delays[n]
			if local_t < 0.0:
				continue
			var freq: float = note_freqs[n]
			var attack: float = minf(1.0, local_t / 0.007)
			var env: float = exp(-7.8 * local_t)
			var overtone_env: float = exp(-12.5 * local_t)
			var p: float = TAU * freq * local_t
			var harmonic: float = (
				sin(p) * 0.68 * env
				+ sin(p * 2.0) * 0.22 * overtone_env
				+ sin(p * 1.0025) * 0.10 * env
			)
			mix += harmonic * attack * note_gains[n]

		# Soft vellum leaf-turn rustle blended under the ascending harmonics
		var rustle_env: float = minf(1.0, t / 0.015) * exp(-24.0 * t)
		var tail_fade: float = clampf((SONG_CYCLE_CUE_DURATION_SEC - t) / 0.045, 0.0, 1.0)
		var sample_f: float = (mix + rustle_lp * rustle_env * 0.14) * tail_fade * 0.85
		data.encode_s16(i * 2, int(clampf(sample_f, -0.95, 0.95) * 32767.0))

	return _build_wav(data)


func _build_wav(pcm_data: PackedByteArray) -> AudioStreamWAV:
	var wav: AudioStreamWAV = AudioStreamWAV.new()
	wav.format = AudioStreamWAV.FORMAT_16_BITS
	wav.mix_rate = SAMPLE_RATE
	wav.stereo = false
	wav.data = pcm_data
	return wav
