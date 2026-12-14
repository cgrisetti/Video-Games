class_name BracedInstrumentController
extends Node

## Owns the Braced Directional Strum runtime (SPEC.md §5.2, TECH_DESIGN.md §3):
## bridges EventBus.strum_triggered / strum_hold_bloomed / strum_released + braced-stance gating
## -> MotifMatcher + AcousticHarpSynth + 3D rising smokey Celtic mist-glyphs
## -> EventBus.motif_note_progress / motif_matched / motif_damped.

const DEFAULT_MOTIF_PATHS: Array[String] = [
	"res://data/motifs/loch_mor_calling.tres",
	"res://data/motifs/loch_mor_unbinding.tres",
]

const EMITTER_HEIGHT_OFFSET_M: float = 1.48
const GLYPH_TEX_SIZE: int = 128


class _CelticMistGlyph3D:
	extends Node3D

	var velocity: Vector3 = Vector3(0.0, 1.15, 0.0)
	var drift_amp_m: float = 0.16
	var drift_freq_rad: float = 2.4
	var drift_phase: float = 0.0
	var lifetime_sec: float = 1.45
	var elapsed_sec: float = 0.0
	var start_scale: float = 0.55
	var end_scale: float = 1.25
	var base_modulate: Color = Color(0.95, 0.92, 0.84, 0.95)
	var main_sprite: Sprite3D = null
	var smoke_sprites: Array[Sprite3D] = []
	var smoke_offsets: Array[Vector3] = []
	var _origin_x: float = 0.0
	var _origin_z: float = 0.0

	func setup(
		world_pos: Vector3,
		glyph_tex: ImageTexture,
		smoke_tex: ImageTexture,
		tint: Color,
		p_velocity: Vector3,
		p_lifetime: float,
		p_start_scale: float,
		p_end_scale: float,
		p_drift_amp: float,
		p_drift_phase: float
	) -> void:
		position = world_pos
		_origin_x = world_pos.x
		_origin_z = world_pos.z
		base_modulate = tint
		velocity = p_velocity
		lifetime_sec = maxf(0.25, p_lifetime)
		start_scale = p_start_scale
		end_scale = p_end_scale
		drift_amp_m = p_drift_amp
		drift_phase = p_drift_phase

		main_sprite = Sprite3D.new()
		main_sprite.texture = glyph_tex
		main_sprite.billboard = BaseMaterial3D.BILLBOARD_ENABLED
		main_sprite.shaded = false
		main_sprite.transparent = true
		main_sprite.pixel_size = 0.0056
		main_sprite.modulate = Color(tint.r, tint.g, tint.b, 0.0)
		add_child(main_sprite)

		var puff_offsets: Array[Vector3] = [
			Vector3(-0.12, -0.08, 0.04),
			Vector3(0.11, -0.16, -0.05),
		]
		for off: Vector3 in puff_offsets:
			var puff: Sprite3D = Sprite3D.new()
			puff.texture = smoke_tex
			puff.billboard = BaseMaterial3D.BILLBOARD_ENABLED
			puff.shaded = false
			puff.transparent = true
			puff.pixel_size = 0.0072
			puff.position = off
			puff.modulate = Color(tint.r, tint.g, tint.b, 0.0)
			add_child(puff)
			smoke_sprites.append(puff)
			smoke_offsets.append(off)

	func _process(delta: float) -> void:
		elapsed_sec += maxf(0.0, delta)
		var t: float = clampf(elapsed_sec / lifetime_sec, 0.0, 1.0)
		if t >= 1.0:
			queue_free()
			return

		# Smooth rise that eases softly as the mist glyph disperses into the highland air
		var ease_rise: float = 1.0 - pow(1.0 - t, 1.8)
		var cur_x: float = _origin_x + velocity.x * elapsed_sec + sin(elapsed_sec * drift_freq_rad + drift_phase) * drift_amp_m * t
		var cur_z: float = _origin_z + velocity.z * elapsed_sec + cos(elapsed_sec * (drift_freq_rad * 0.8) + drift_phase) * drift_amp_m * t
		var cur_y: float = position.y + velocity.y * (1.0 - 0.55 * t) * delta
		position = Vector3(cur_x, cur_y, cur_z)

		var fade_in: float = clampf(t / 0.12, 0.0, 1.0)
		var fade_out: float = clampf((1.0 - t) / 0.42, 0.0, 1.0)
		var alpha: float = base_modulate.a * fade_in * (fade_out * fade_out)

		var s: float = lerpf(start_scale, end_scale, ease_rise)
		if main_sprite != null:
			main_sprite.scale = Vector3.ONE * s
			main_sprite.modulate = Color(base_modulate.r, base_modulate.g, base_modulate.b, alpha)

		for idx: int in range(smoke_sprites.size()):
			var puff: Sprite3D = smoke_sprites[idx]
			var base_off: Vector3 = smoke_offsets[idx]
			var swirl: float = elapsed_sec * (1.4 + float(idx) * 0.6) + drift_phase
			puff.position = base_off * (1.0 + t * 1.9) + Vector3(sin(swirl) * 0.08, -0.18 * t, cos(swirl) * 0.08)
			puff.scale = Vector3.ONE * (0.75 + t * 1.45)
			puff.modulate = Color(base_modulate.r, base_modulate.g, base_modulate.b, alpha * 0.44)


var matcher: MotifMatcher = null
var synth: AcousticHarpSynth = null
var is_braced: bool = false
var last_outcome: MotifMatcher.MatchOutcome = null
var emitter_node: Node3D = null

## Telemetry fields for deterministic GUT verification
var spawned_glyph_count: int = 0
var last_spawned_glyph_kind: StringName = &""
var hold_bloom_count: int = 0

var _clock_sec: float = 0.0
var _played_press_pluck_for_active_strum: bool = false
var _played_bloom_for_active_strum: bool = false
var _glyph_textures: Dictionary[String, ImageTexture] = {}
var _smoke_puff_texture: ImageTexture = null
var _charge_ring_texture: ImageTexture = null
var _charge_sprite: Sprite3D = null


func _ready() -> void:
	if matcher == null:
		matcher = MotifMatcher.new()

	if synth == null:
		synth = AcousticHarpSynth.new()
		synth.name = "AcousticHarpSynth"
		add_child(synth)
	elif synth.get_parent() == null:
		add_child(synth)

	_load_default_motifs()
	is_braced = InputRouter.is_instrument_ready

	if not EventBus.instrument_ready_changed.is_connected(_on_instrument_ready_changed):
		var _e1: int = EventBus.instrument_ready_changed.connect(_on_instrument_ready_changed)
	if not EventBus.strum_triggered.is_connected(_on_strum_triggered):
		var _e2: int = EventBus.strum_triggered.connect(_on_strum_triggered)
	if not EventBus.strum_hold_bloomed.is_connected(_on_strum_hold_bloomed):
		var _e3: int = EventBus.strum_hold_bloomed.connect(_on_strum_hold_bloomed)
	if not EventBus.strum_released.is_connected(_on_strum_released):
		var _e4: int = EventBus.strum_released.connect(_on_strum_released)


func _exit_tree() -> void:
	if EventBus.instrument_ready_changed.is_connected(_on_instrument_ready_changed):
		EventBus.instrument_ready_changed.disconnect(_on_instrument_ready_changed)
	if EventBus.strum_triggered.is_connected(_on_strum_triggered):
		EventBus.strum_triggered.disconnect(_on_strum_triggered)
	if EventBus.strum_hold_bloomed.is_connected(_on_strum_hold_bloomed):
		EventBus.strum_hold_bloomed.disconnect(_on_strum_hold_bloomed)
	if EventBus.strum_released.is_connected(_on_strum_released):
		EventBus.strum_released.disconnect(_on_strum_released)
	if _charge_sprite != null and is_instance_valid(_charge_sprite):
		_charge_sprite.queue_free()
		_charge_sprite = null


func _process(delta: float) -> void:
	if get_tree().paused:
		return
	_clock_sec += maxf(0.0, delta)
	_update_live_hold_charge_visual()


func set_emitter_node(node: Node3D) -> void:
	emitter_node = node


func advance_clock(delta_sec: float) -> void:
	_clock_sec += maxf(0.0, delta_sec)


func get_clock_sec() -> float:
	return _clock_sec


func register_motif(motif: MotifDefinition) -> void:
	if matcher == null:
		matcher = MotifMatcher.new()
	matcher.register_motif(motif)


func preview_motif(motif_id: StringName) -> bool:
	if matcher == null or synth == null or motif_id == &"":
		return false
	for motif: MotifDefinition in matcher.get_registered_motifs():
		if motif.motif_id == motif_id:
			synth.play_motif_preview(motif)
			return true
	return false


func handle_strum_released(
	direction_id: StringName,
	_hold_duration_sec: float,
	is_hold: bool,
	timestamp_sec: float = -1.0
) -> MotifMatcher.MatchOutcome:
	if not is_braced:
		return null

	if matcher == null:
		matcher = MotifMatcher.new()

	var resolved_ts: float = timestamp_sec if timestamp_sec >= 0.0 else _clock_sec
	var dir: MotifDefinition.NoteDirection = MotifMatcher.direction_from_string_name(direction_id)
	matcher.active_motif_id = WorldState.active_song_id

	var difficulty: DifficultyConfig = WorldState.difficulty_config
	if difficulty == null:
		difficulty = DifficultyConfig.new()

	var outcome: MotifMatcher.MatchOutcome = matcher.push_strum(dir, is_hold, resolved_ts, difficulty)
	last_outcome = outcome

	var already_plucked: bool = _played_press_pluck_for_active_strum
	var already_bloomed: bool = _played_bloom_for_active_strum
	_played_press_pluck_for_active_strum = false
	_played_bloom_for_active_strum = false

	if outcome.matched:
		if synth != null:
			if not already_plucked and not already_bloomed:
				synth.play_note(dir, is_hold)
			synth.play_completion_chord()
		_spawn_mist_glyph(dir, is_hold, false, true)
		EventBus.motif_note_progress.emit(outcome.matched_motif_id, outcome.matched_count, outcome.total_count)
		EventBus.motif_matched.emit(outcome.matched_motif_id)
	elif outcome.damped:
		if synth != null:
			synth.play_damp()
		_spawn_mist_glyph(dir, is_hold, true, false)
		EventBus.motif_damped.emit(direction_id, is_hold)
	elif outcome.matched_count > 0:
		if synth != null:
			if is_hold and not already_bloomed:
				synth.play_note(dir, true)
			elif not is_hold and not already_plucked:
				synth.play_note(dir, false)
		_spawn_mist_glyph(dir, is_hold, false, false)
		EventBus.motif_note_progress.emit(outcome.progress_motif_id, outcome.matched_count, outcome.total_count)
	else:
		if synth != null and not already_plucked and not already_bloomed:
			synth.play_note(dir, is_hold)
		_spawn_mist_glyph(dir, is_hold, false, false)

	return outcome


func _load_default_motifs() -> void:
	for path: String in DEFAULT_MOTIF_PATHS:
		if not ResourceLoader.exists(path):
			continue
		var loaded: Resource = load(path)
		if loaded is MotifDefinition:
			var motif: MotifDefinition = loaded
			matcher.register_motif(motif)


func _on_instrument_ready_changed(is_ready: bool) -> void:
	is_braced = is_ready
	if not is_braced:
		_played_press_pluck_for_active_strum = false
		_played_bloom_for_active_strum = false
		if matcher != null:
			matcher.clear_buffer()
		if _charge_sprite != null and is_instance_valid(_charge_sprite):
			_charge_sprite.visible = false


func _on_strum_triggered(direction_id: StringName) -> void:
	if not is_braced:
		return
	var dir: MotifDefinition.NoteDirection = MotifMatcher.direction_from_string_name(direction_id)
	_played_press_pluck_for_active_strum = true
	_played_bloom_for_active_strum = false
	if synth != null:
		synth.play_note(dir, false, -4.5)


func _on_strum_hold_bloomed(direction_id: StringName) -> void:
	if not is_braced:
		return
	var dir: MotifDefinition.NoteDirection = MotifMatcher.direction_from_string_name(direction_id)
	_played_bloom_for_active_strum = true
	hold_bloom_count += 1
	if synth != null:
		synth.play_hold_bloom(dir, -2.5)


func _on_strum_released(direction_id: StringName, hold_duration_sec: float, is_hold: bool) -> void:
	var _outcome: MotifMatcher.MatchOutcome = handle_strum_released(direction_id, hold_duration_sec, is_hold)


func _resolve_world_host() -> Node3D:
	if emitter_node != null and is_instance_valid(emitter_node):
		var emitter_parent: Node = emitter_node.get_parent()
		if emitter_parent is Node3D:
			return emitter_parent as Node3D
		return emitter_node
	var p: Node = get_parent()
	if p is Node3D:
		return p as Node3D
	return null


func _resolve_emitter_world_pos() -> Vector3:
	if emitter_node != null and is_instance_valid(emitter_node):
		return emitter_node.global_position + Vector3(0.0, EMITTER_HEIGHT_OFFSET_M, 0.0)
	var p: Node = get_parent()
	if p is Node3D:
		var n3: Node3D = p as Node3D
		return n3.global_position + Vector3(0.0, EMITTER_HEIGHT_OFFSET_M, 0.0)
	return Vector3(0.0, EMITTER_HEIGHT_OFFSET_M, 0.0)


func _update_live_hold_charge_visual() -> void:
	if not is_braced or not InputRouter.is_strum_holding():
		if _charge_sprite != null and is_instance_valid(_charge_sprite):
			_charge_sprite.visible = false
		return

	var host: Node3D = _resolve_world_host()
	if host == null:
		return

	if _charge_sprite == null or not is_instance_valid(_charge_sprite):
		_ensure_shared_mist_textures()
		_charge_sprite = Sprite3D.new()
		_charge_sprite.name = "StrumHoldChargeHalo"
		_charge_sprite.texture = _charge_ring_texture
		_charge_sprite.billboard = BaseMaterial3D.BILLBOARD_ENABLED
		_charge_sprite.shaded = false
		_charge_sprite.transparent = true
		_charge_sprite.pixel_size = 0.0052
		host.add_child(_charge_sprite)

	var progress: float = InputRouter.get_strum_hold_progress()
	var bloomed: bool = progress >= 1.0
	var base_pos: Vector3 = _resolve_emitter_world_pos()
	_charge_sprite.visible = true
	_charge_sprite.global_position = base_pos + Vector3(0.0, 0.05 + progress * 0.14, 0.0)

	if bloomed:
		var pulse: float = 1.0 + sin(_clock_sec * 12.0) * 0.10
		_charge_sprite.scale = Vector3.ONE * (1.18 * pulse)
		_charge_sprite.modulate = Color(1.0, 0.86, 0.48, 0.92)
	else:
		_charge_sprite.scale = Vector3.ONE * lerpf(0.45, 0.95, progress)
		_charge_sprite.modulate = Color(0.84, 0.90, 0.94, 0.35 + progress * 0.42)


func _spawn_mist_glyph(
	dir: MotifDefinition.NoteDirection,
	is_hold: bool,
	is_damped: bool,
	is_completion: bool
) -> void:
	spawned_glyph_count += 1
	if is_completion:
		last_spawned_glyph_kind = &"completed"
	elif is_damped:
		last_spawned_glyph_kind = &"damped"
	elif is_hold:
		last_spawned_glyph_kind = &"hold"
	else:
		last_spawned_glyph_kind = &"tap"

	var host: Node3D = _resolve_world_host()
	if host == null or not is_inside_tree():
		return

	_ensure_shared_mist_textures()
	var origin: Vector3 = _resolve_emitter_world_pos()
	var glyph_tex: ImageTexture = _get_or_build_glyph_texture(dir, is_hold, is_damped)

	if is_damped:
		var ash: _CelticMistGlyph3D = _CelticMistGlyph3D.new()
		ash.setup(
			origin + Vector3(0.0, -0.08, 0.0),
			glyph_tex,
			_smoke_puff_texture,
			Color(0.56, 0.54, 0.52, 0.72),
			Vector3(0.28, -0.18, 0.12),
			0.75,
			0.52,
			0.88,
			0.10,
			_clock_sec * 3.1
		)
		host.add_child(ash)
		return

	var tint: Color = Color(0.99, 0.85, 0.52, 0.96) if is_hold else Color(0.88, 0.94, 0.96, 0.92)
	var vel: Vector3 = Vector3(0.0, 1.38 if is_hold else 1.12, 0.0)
	var life: float = 2.05 if is_hold else 1.40
	var s0: float = 0.64 if is_hold else 0.52
	var s1: float = 1.48 if is_hold else 1.10

	var wisp: _CelticMistGlyph3D = _CelticMistGlyph3D.new()
	wisp.setup(origin, glyph_tex, _smoke_puff_texture, tint, vel, life, s0, s1, 0.18 if is_hold else 0.12, _clock_sec * 2.3)
	host.add_child(wisp)

	if is_completion:
		# Four shimmering Celtic mist echoes lift outward together like the loch answering back.
		var ring_dirs: Array[MotifDefinition.NoteDirection] = [
			MotifDefinition.NoteDirection.NORTH,
			MotifDefinition.NoteDirection.EAST,
			MotifDefinition.NoteDirection.SOUTH,
			MotifDefinition.NoteDirection.WEST,
		]
		for idx: int in range(ring_dirs.size()):
			var angle: float = (float(idx) / 4.0) * TAU + 0.35
			var radial: Vector3 = Vector3(cos(angle) * 0.45, 0.12, sin(angle) * 0.45)
			var echo_tex: ImageTexture = _get_or_build_glyph_texture(ring_dirs[idx], true, false)
			var echo: _CelticMistGlyph3D = _CelticMistGlyph3D.new()
			echo.setup(
				origin + radial * 0.65,
				echo_tex,
				_smoke_puff_texture,
				Color(0.98, 0.88, 0.58, 0.88),
				Vector3(cos(angle) * 0.52, 1.45, sin(angle) * 0.52),
				2.35,
				0.58,
				1.38,
				0.22,
				angle
			)
			host.add_child(echo)


func _ensure_shared_mist_textures() -> void:
	if _smoke_puff_texture == null:
		var img: Image = Image.create(64, 64, false, Image.FORMAT_RGBA8)
		img.fill(Color(0.0, 0.0, 0.0, 0.0))
		var c: Vector2 = Vector2(32.0, 32.0)
		for y: int in range(64):
			for x: int in range(64):
				var d: float = Vector2(float(x), float(y)).distance_to(c) / 30.0
				if d < 1.0:
					var w: float = pow(1.0 - d, 2.2)
					img.set_pixel(x, y, Color(1.0, 1.0, 1.0, w * 0.65))
		_smoke_puff_texture = ImageTexture.create_from_image(img)

	if _charge_ring_texture == null:
		var rimg: Image = Image.create(96, 96, false, Image.FORMAT_RGBA8)
		rimg.fill(Color(0.0, 0.0, 0.0, 0.0))
		var rc: Vector2 = Vector2(48.0, 48.0)
		for y: int in range(96):
			for x: int in range(96):
				var p: Vector2 = Vector2(float(x), float(y))
				var dist: float = p.distance_to(rc)
				var ring_a: float = clampf(1.0 - absf(dist - 30.0) / 5.5, 0.0, 1.0)
				var core_a: float = pow(clampf(1.0 - dist / 24.0, 0.0, 1.0), 2.4) * 0.45
				var alpha: float = clampf(ring_a * 0.92 + core_a, 0.0, 1.0)
				if alpha > 0.005:
					rimg.set_pixel(x, y, Color(1.0, 1.0, 1.0, alpha))
		_charge_ring_texture = ImageTexture.create_from_image(rimg)


func _get_or_build_glyph_texture(
	dir: MotifDefinition.NoteDirection,
	is_hold: bool,
	is_damped: bool
) -> ImageTexture:
	var key: String = "%d_%d_%d" % [int(dir), 1 if is_hold else 0, 1 if is_damped else 0]
	if _glyph_textures.has(key):
		return _glyph_textures[key]

	var img: Image = Image.create(GLYPH_TEX_SIZE, GLYPH_TEX_SIZE, false, Image.FORMAT_RGBA8)
	img.fill(Color(0.0, 0.0, 0.0, 0.0))

	var cx: float = float(GLYPH_TEX_SIZE) * 0.5
	var cy: float = 46.0 if is_hold else 58.0

	if is_damped:
		# Soft muted sideways ash-curl for damped note
		for step_i: int in range(36):
			var t: float = float(step_i) / 35.0
			var px: float = 28.0 + t * 72.0
			var py: float = 64.0 + sin(t * PI * 2.2) * 10.0 + t * 14.0
			_stamp_soft_disc(img, px, py, lerpf(8.5, 4.0, t), Color(0.86, 0.84, 0.82, 0.65 * (1.0 - t * 0.5)))
	else:
		# Soft luminous misty aura behind the Celtic compass diamond
		_stamp_soft_disc(img, cx, cy, 36.0, Color(1.0, 1.0, 1.0, 0.24))

		# Celtic 4-point diamond outline
		var r: float = 24.0
		var top: Vector2 = Vector2(cx, cy - r)
		var right: Vector2 = Vector2(cx + r, cy)
		var bottom: Vector2 = Vector2(cx, cy + r)
		var left: Vector2 = Vector2(cx - r, cy)
		var line_col: Color = Color(1.0, 1.0, 1.0, 0.90)
		_draw_soft_segment(img, top, right, 2.2, line_col)
		_draw_soft_segment(img, right, bottom, 2.2, line_col)
		_draw_soft_segment(img, bottom, left, 2.2, line_col)
		_draw_soft_segment(img, left, top, 2.2, line_col)

		# Directional glowing Celtic compass point
		var tip_vec: Vector2 = _dir_unit_vector(dir)
		var tip_pt: Vector2 = Vector2(cx, cy) + tip_vec * (r + 4.0)
		_draw_soft_segment(img, Vector2(cx, cy), tip_pt, 3.6, Color(1.0, 1.0, 1.0, 1.0))
		_stamp_soft_disc(img, tip_pt.x, tip_pt.y, 7.2, Color(1.0, 1.0, 1.0, 0.98))
		_stamp_soft_disc(img, cx, cy, 4.2, Color(1.0, 1.0, 1.0, 0.95))

		if is_hold:
			# Flowing Celtic wavy ribbon tail descending beneath the diamond (matches •〰 Hold glyph)
			var prev: Vector2 = Vector2(cx, cy + r + 4.0)
			for seg_i: int in range(1, 28):
				var frac: float = float(seg_i) / 27.0
				var cur: Vector2 = Vector2(
					cx + sin(frac * TAU * 1.45) * lerpf(9.0, 15.0, frac),
					cy + r + 4.0 + frac * 44.0
				)
				var seg_a: float = (1.0 - frac * 0.65) * 0.95
				_draw_soft_segment(img, prev, cur, lerpf(3.4, 1.4, frac), Color(1.0, 1.0, 1.0, seg_a))
				prev = cur
		else:
			# Crisp mist-spark dot beneath diamond (matches • Tap glyph)
			_stamp_soft_disc(img, cx, cy + r + 14.0, 6.2, Color(1.0, 1.0, 1.0, 0.96))

	var tex: ImageTexture = ImageTexture.create_from_image(img)
	_glyph_textures[key] = tex
	return tex


func _dir_unit_vector(dir: MotifDefinition.NoteDirection) -> Vector2:
	match dir:
		MotifDefinition.NoteDirection.NORTH:
			return Vector2(0.0, -1.0)
		MotifDefinition.NoteDirection.EAST:
			return Vector2(1.0, 0.0)
		MotifDefinition.NoteDirection.SOUTH:
			return Vector2(0.0, 1.0)
		MotifDefinition.NoteDirection.WEST:
			return Vector2(-1.0, 0.0)
		MotifDefinition.NoteDirection.NE:
			return Vector2(0.7071, -0.7071)
		MotifDefinition.NoteDirection.SE:
			return Vector2(0.7071, 0.7071)
		MotifDefinition.NoteDirection.SW:
			return Vector2(-0.7071, 0.7071)
		MotifDefinition.NoteDirection.NW:
			return Vector2(-0.7071, -0.7071)
	return Vector2(0.0, -1.0)


func _stamp_soft_disc(img: Image, cx: float, cy: float, radius: float, col: Color) -> void:
	var x0: int = maxi(0, int(floorf(cx - radius)))
	var x1: int = mini(GLYPH_TEX_SIZE - 1, int(ceilf(cx + radius)))
	var y0: int = maxi(0, int(floorf(cy - radius)))
	var y1: int = mini(GLYPH_TEX_SIZE - 1, int(ceilf(cy + radius)))
	var center: Vector2 = Vector2(cx, cy)
	for y: int in range(y0, y1 + 1):
		for x: int in range(x0, x1 + 1):
			var d: float = Vector2(float(x), float(y)).distance_to(center) / maxf(0.5, radius)
			if d < 1.0:
				var falloff: float = pow(1.0 - d, 1.6)
				var src_a: float = col.a * falloff
				var existing: Color = img.get_pixel(x, y)
				var out_a: float = clampf(existing.a + src_a * (1.0 - existing.a), 0.0, 1.0)
				img.set_pixel(x, y, Color(col.r, col.g, col.b, out_a))


func _draw_soft_segment(img: Image, a: Vector2, b: Vector2, radius: float, col: Color) -> void:
	var dist: float = a.distance_to(b)
	var steps: int = maxi(2, int(ceilf(dist / maxf(1.0, radius * 0.5))))
	for i: int in range(steps + 1):
		var t: float = float(i) / float(steps)
		var p: Vector2 = a.lerp(b, t)
		_stamp_soft_disc(img, p.x, p.y, radius, col)
