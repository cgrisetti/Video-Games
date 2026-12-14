class_name VellumNotificationStack
extends Control

## Top-right torn-vellum margin slips (320 px wide, mouse_filter = IGNORE, ~3.8 s fade).
## Listens to EventBus.folio_notification_requested(kicker, body) per ADR-013.

const SLIP_WIDTH_PX: float = 320.0
const RIGHT_MARGIN_PX: float = 24.0
const TOP_MARGIN_PX: float = 24.0
const SLIP_SPACING_PX: float = 8.0
const DEFAULT_DURATION_SEC: float = 3.8
const FADE_IN_SEC: float = 0.18
const FADE_OUT_SEC: float = 0.60
const MAX_ACTIVE_SLIPS: int = 4

const MIST_PAPER: Color = Color(0.831, 0.808, 0.757, 0.96)
const MIST_BORDER: Color = Color(0.227, 0.243, 0.251, 0.42)
const MIST_INK_PRIMARY: Color = Color(0.133, 0.145, 0.157, 1.0)
const MIST_INK_ACCENT: Color = Color(0.478, 0.231, 0.133, 1.0)
const MIST_THREAD: Color = Color(0.561, 0.227, 0.141, 0.72)

const HEARTH_PAPER: Color = Color(0.906, 0.847, 0.745, 0.97)
const HEARTH_BORDER: Color = Color(0.494, 0.322, 0.173, 0.46)
const HEARTH_INK_PRIMARY: Color = Color(0.165, 0.125, 0.094, 1.0)
const HEARTH_INK_ACCENT: Color = Color(0.580, 0.227, 0.102, 1.0)
const HEARTH_THREAD: Color = Color(0.651, 0.239, 0.118, 0.78)


class _SlipCard:
	extends PanelContainer

	var is_hearth: bool = false
	var kicker_label: Label = null
	var body_label: Label = null

	func _init() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		custom_minimum_size = Vector2(SLIP_WIDTH_PX, 54.0)
		size_flags_horizontal = Control.SIZE_SHRINK_END

		var margin: MarginContainer = MarginContainer.new()
		margin.mouse_filter = Control.MOUSE_FILTER_IGNORE
		margin.add_theme_constant_override("margin_left", 18)
		margin.add_theme_constant_override("margin_right", 14)
		margin.add_theme_constant_override("margin_top", 9)
		margin.add_theme_constant_override("margin_bottom", 9)
		add_child(margin)

		var vbox: VBoxContainer = VBoxContainer.new()
		vbox.mouse_filter = Control.MOUSE_FILTER_IGNORE
		vbox.add_theme_constant_override("separation", 2)
		margin.add_child(vbox)

		kicker_label = Label.new()
		kicker_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
		kicker_label.add_theme_font_size_override("font_size", 11)
		vbox.add_child(kicker_label)

		body_label = Label.new()
		body_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
		body_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		body_label.add_theme_font_size_override("font_size", 13)
		vbox.add_child(body_label)

		apply_palette(false)

	func apply_palette(hearth_mode: bool) -> void:
		is_hearth = hearth_mode
		var style: StyleBoxFlat = StyleBoxFlat.new()
		style.bg_color = HEARTH_PAPER if is_hearth else MIST_PAPER
		style.border_color = HEARTH_BORDER if is_hearth else MIST_BORDER
		style.border_width_left = 1
		style.border_width_top = 1
		style.border_width_right = 1
		style.border_width_bottom = 1
		style.corner_radius_top_left = 3
		style.corner_radius_top_right = 8
		style.corner_radius_bottom_right = 4
		style.corner_radius_bottom_left = 2
		style.shadow_color = Color(0.04, 0.06, 0.08, 0.36)
		style.shadow_size = 6
		add_theme_stylebox_override("panel", style)

		if kicker_label != null:
			kicker_label.add_theme_color_override("font_color", HEARTH_INK_ACCENT if is_hearth else MIST_INK_ACCENT)
		if body_label != null:
			body_label.add_theme_color_override("font_color", HEARTH_INK_PRIMARY if is_hearth else MIST_INK_PRIMARY)
		queue_redraw()

	func _draw() -> void:
		# Stitched vellum thread along left edge + torn-paper corner fold
		var thread_col: Color = HEARTH_THREAD if is_hearth else MIST_THREAD
		var y: float = 8.0
		var y_end: float = maxf(8.0, size.y - 8.0)
		while y < y_end:
			var seg_end: float = minf(y + 5.0, y_end)
			draw_line(Vector2(8.0, y), Vector2(8.0, seg_end), thread_col, 2.0, true)
			y += 8.5

		# Small torn notch accent at top-right
		var fold_sz: float = 12.0
		var fold_poly: PackedVector2Array = PackedVector2Array([
			Vector2(size.x - fold_sz, 0.0),
			Vector2(size.x, 0.0),
			Vector2(size.x, fold_sz),
		])
		draw_colored_polygon(fold_poly, Color(0.10, 0.12, 0.14, 0.20))


class _SlipRecord:
	var kicker: String = ""
	var body: String = ""
	var elapsed_sec: float = 0.0
	var remaining_sec: float = DEFAULT_DURATION_SEC
	var card: _SlipCard = null


var _stack_box: VBoxContainer = null
var _slips: Array[_SlipRecord] = []
var _is_hearth: bool = false


func _init() -> void:
	name = "VellumNotificationStack"
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	set_anchors_preset(Control.PRESET_TOP_RIGHT)
	_ensure_ui()


func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_ensure_ui()
	if not EventBus.folio_notification_requested.is_connected(_on_notification_requested):
		var _e1: int = EventBus.folio_notification_requested.connect(_on_notification_requested)
	var vp: Viewport = get_viewport()
	if vp != null:
		apply_viewport_layout(vp.get_visible_rect().size)
	else:
		apply_viewport_layout(Vector2(1280.0, 800.0))


func _exit_tree() -> void:
	if EventBus.folio_notification_requested.is_connected(_on_notification_requested):
		EventBus.folio_notification_requested.disconnect(_on_notification_requested)


func _process(delta: float) -> void:
	if not _slips.is_empty():
		step_notifications(delta)


func _ensure_ui() -> void:
	if _stack_box != null:
		return
	_stack_box = VBoxContainer.new()
	_stack_box.name = "SlipStack"
	_stack_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_stack_box.add_theme_constant_override("separation", int(SLIP_SPACING_PX))
	_stack_box.custom_minimum_size = Vector2(SLIP_WIDTH_PX, 0.0)
	add_child(_stack_box)


func apply_viewport_layout(viewport_size: Vector2) -> void:
	var w: float = minf(SLIP_WIDTH_PX, maxf(160.0, viewport_size.x - RIGHT_MARGIN_PX * 2.0))
	position = Vector2(maxf(0.0, viewport_size.x - w - RIGHT_MARGIN_PX), TOP_MARGIN_PX)
	size = Vector2(w, maxf(240.0, viewport_size.y * 0.45))
	custom_minimum_size = Vector2(w, 0.0)
	if _stack_box != null:
		_stack_box.custom_minimum_size = Vector2(w, 0.0)
		_stack_box.size = Vector2(w, _stack_box.size.y)


func set_hearth_palette(is_hearth: bool) -> void:
	_is_hearth = is_hearth
	for rec: _SlipRecord in _slips:
		if rec.card != null:
			rec.card.apply_palette(_is_hearth)


func _on_notification_requested(kicker: String, body: String) -> void:
	push_notification(kicker, body)


func push_notification(kicker: String, body: String) -> void:
	_ensure_ui()
	var clean_kicker: String = kicker.strip_edges()
	var clean_body: String = body.strip_edges()
	if clean_kicker.is_empty() and clean_body.is_empty():
		return

	while _slips.size() >= MAX_ACTIVE_SLIPS:
		var oldest: _SlipRecord = _slips[0]
		_slips.remove_at(0)
		if oldest.card != null:
			oldest.card.queue_free()

	var card: _SlipCard = _SlipCard.new()
	card.kicker_label.text = clean_kicker.to_upper()
	card.body_label.text = clean_body
	card.apply_palette(_is_hearth)
	_stack_box.add_child(card)

	var rec: _SlipRecord = _SlipRecord.new()
	rec.kicker = clean_kicker
	rec.body = clean_body
	rec.elapsed_sec = 0.0
	rec.remaining_sec = DEFAULT_DURATION_SEC
	rec.card = card
	_slips.append(rec)


func step_notifications(delta: float) -> void:
	var step_sec: float = maxf(0.0, delta)
	var idx: int = _slips.size() - 1
	while idx >= 0:
		var rec: _SlipRecord = _slips[idx]
		rec.elapsed_sec += step_sec
		rec.remaining_sec -= step_sec
		if rec.remaining_sec <= 0.0:
			if rec.card != null:
				rec.card.queue_free()
			_slips.remove_at(idx)
		elif rec.card != null:
			var alpha: float = 1.0
			if rec.elapsed_sec < FADE_IN_SEC:
				alpha = clampf(rec.elapsed_sec / FADE_IN_SEC, 0.0, 1.0)
			elif rec.remaining_sec < FADE_OUT_SEC:
				alpha = clampf(rec.remaining_sec / FADE_OUT_SEC, 0.0, 1.0)
			rec.card.modulate = Color(1.0, 1.0, 1.0, alpha)
		idx -= 1


func get_active_count() -> int:
	return _slips.size()


func get_latest_kicker() -> String:
	if _slips.is_empty():
		return ""
	return _slips[_slips.size() - 1].kicker


func get_latest_body() -> String:
	if _slips.is_empty():
		return ""
	return _slips[_slips.size() - 1].body


func get_displayed_texts() -> Array[String]:
	var texts: Array[String] = []
	for rec: _SlipRecord in _slips:
		texts.append(rec.kicker)
		texts.append(rec.body)
	return texts


func clear_all() -> void:
	for rec: _SlipRecord in _slips:
		if rec.card != null:
			rec.card.queue_free()
	_slips.clear()
