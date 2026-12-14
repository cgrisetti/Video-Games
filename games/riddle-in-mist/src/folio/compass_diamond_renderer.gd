class_name CompassDiamondRenderer
extends Control

## Custom-drawn 4-Point (expanding cleanly to 8-Point) Compass Diamonds + Tap/Hold ink tails.
## Mirrors docs/mockups/folio_800p.html v3 notation with zero console button prompts.

const COMPACT_SIZE: Vector2 = Vector2(248.0, 56.0)
const FULL_SIZE: Vector2 = Vector2(386.0, 62.0)

const COMPACT_RADIUS: float = 15.0
const FULL_RADIUS: float = 16.0
const CENTER_Y: float = 22.0

## Cool Moor Mist Palette
const MIST_PAPER: Color = Color(0.831, 0.808, 0.757, 1.0)
const MIST_INK_PRIMARY: Color = Color(0.133, 0.145, 0.157, 1.0)
const MIST_INK_SECONDARY: Color = Color(0.290, 0.310, 0.329, 1.0)
const MIST_INK_FAINT: Color = Color(0.133, 0.145, 0.157, 0.24)
const MIST_INK_ACCENT: Color = Color(0.478, 0.231, 0.133, 1.0)

## Warm Hearth Palette
const HEARTH_PAPER: Color = Color(0.906, 0.847, 0.745, 1.0)
const HEARTH_INK_PRIMARY: Color = Color(0.165, 0.125, 0.094, 1.0)
const HEARTH_INK_SECONDARY: Color = Color(0.361, 0.282, 0.220, 1.0)
const HEARTH_INK_FAINT: Color = Color(0.165, 0.125, 0.094, 0.24)
const HEARTH_INK_ACCENT: Color = Color(0.580, 0.227, 0.102, 1.0)

## Live Feedback Colors
const MATCHED_MOSS: Color = Color(0.176, 0.435, 0.306, 1.0)
const LIT_EMBER: Color = Color(0.769, 0.290, 0.110, 1.0)

var _motif: MotifDefinition = null
var _compact: bool = false
var _matched_count: int = 0
var _lit_index: int = -1
var _hold_charge: float = 0.0
var _is_hearth: bool = false
var _show_sub_labels: bool = true


func _init() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	custom_minimum_size = FULL_SIZE
	size = FULL_SIZE


func set_motif(motif: MotifDefinition, compact: bool = false) -> void:
	_motif = motif
	_compact = compact
	var target_size: Vector2 = COMPACT_SIZE if _compact else FULL_SIZE
	custom_minimum_size = target_size
	if size.x < target_size.x or size.y < target_size.y:
		size = target_size
	if _motif == null:
		_matched_count = 0
	else:
		_matched_count = clampi(_matched_count, 0, _motif.notes.size())
	queue_redraw()


func set_matched_count(count: int) -> void:
	var limit: int = _motif.notes.size() if _motif != null else 0
	var clamped: int = clampi(count, 0, limit)
	if clamped == _matched_count:
		return
	_matched_count = clamped
	queue_redraw()


func set_hearth_palette(is_hearth: bool) -> void:
	if _is_hearth == is_hearth:
		return
	_is_hearth = is_hearth
	queue_redraw()


func set_show_sub_labels(show_labels: bool) -> void:
	if _show_sub_labels == show_labels:
		return
	_show_sub_labels = show_labels
	queue_redraw()


func set_lit_index(index: int) -> void:
	if _lit_index == index:
		return
	_lit_index = index
	queue_redraw()


func set_hold_charge(progress: float) -> void:
	var clamped: float = clampf(progress, 0.0, 1.0)
	if absf(clamped - _hold_charge) < 0.005:
		return
	_hold_charge = clamped
	queue_redraw()


func get_motif() -> MotifDefinition:
	return _motif


func get_matched_count() -> int:
	return _matched_count


func is_compact() -> bool:
	return _compact


func is_hearth_palette() -> bool:
	return _is_hearth


func is_eight_direction_mode() -> bool:
	if _motif == null:
		return false
	if _motif.requires_eight_dir:
		return true
	for dir_val: MotifDefinition.NoteDirection in _motif.notes:
		if int(dir_val) >= int(MotifDefinition.NoteDirection.NE):
			return true
	return false


func get_direction_word(dir_val: MotifDefinition.NoteDirection) -> String:
	match dir_val:
		MotifDefinition.NoteDirection.NORTH:
			return "Up"
		MotifDefinition.NoteDirection.EAST:
			return "Right"
		MotifDefinition.NoteDirection.SOUTH:
			return "Down"
		MotifDefinition.NoteDirection.WEST:
			return "Left"
		MotifDefinition.NoteDirection.NE:
			return "Up-Right"
		MotifDefinition.NoteDirection.SE:
			return "Down-Right"
		MotifDefinition.NoteDirection.SW:
			return "Down-Left"
		MotifDefinition.NoteDirection.NW:
			return "Up-Left"
	return "Up"


func _draw() -> void:
	var paper_col: Color = HEARTH_PAPER if _is_hearth else MIST_PAPER
	var ink_primary: Color = HEARTH_INK_PRIMARY if _is_hearth else MIST_INK_PRIMARY
	var ink_secondary: Color = HEARTH_INK_SECONDARY if _is_hearth else MIST_INK_SECONDARY
	var ink_faint: Color = HEARTH_INK_FAINT if _is_hearth else MIST_INK_FAINT
	var ink_accent: Color = HEARTH_INK_ACCENT if _is_hearth else MIST_INK_ACCENT

	var draw_w: float = maxf(size.x, custom_minimum_size.x)
	var draw_h: float = maxf(size.y, custom_minimum_size.y)
	var cy: float = CENTER_Y
	var radius: float = COMPACT_RADIUS if _compact else FULL_RADIUS

	# Subtle dashed guide line across the compass ribbon
	_draw_dashed_horizontal(8.0, draw_w - 8.0, cy, ink_faint, 3.0, 4.0, 1.0)

	if _motif == null or _motif.notes.is_empty():
		return

	var note_count: int = _motif.notes.size()
	var eight_dir: bool = is_eight_direction_mode()
	var margin_x: float = 28.0 if _compact else 40.0
	var span_x: float = maxf(0.0, draw_w - margin_x * 2.0)

	for idx: int in range(note_count):
		var cx: float = draw_w * 0.5
		if note_count > 1:
			var t: float = float(idx) / float(note_count - 1)
			cx = margin_x + span_x * t

		var dir_val: MotifDefinition.NoteDirection = _motif.notes[idx]
		var is_hold: bool = idx < _motif.note_holds.size() and _motif.note_holds[idx]

		var tip_col: Color = ink_primary
		var rhythm_col: Color = ink_accent
		var tail_width: float = 2.2
		if idx < _matched_count:
			tip_col = MATCHED_MOSS
			rhythm_col = MATCHED_MOSS
			tail_width = 2.6
		elif idx == _lit_index:
			tip_col = LIT_EMBER
			rhythm_col = LIT_EMBER
			tail_width = 2.8

		_draw_compass_frame(cx, cy, radius, eight_dir, ink_faint)
		_draw_directional_tip(cx, cy, radius, dir_val, tip_col)

		# Live hold-charge halo around the next compass diamond while strumming (0 -> 0.36 s -> bloom)
		if _hold_charge > 0.01 and idx == _matched_count and _matched_count < note_count:
			var bloomed: bool = _hold_charge >= 0.99
			var halo_col: Color = Color(0.86, 0.56, 0.16, 0.96) if bloomed else Color(0.54, 0.42, 0.28, 0.72)
			var halo_r: float = radius + (4.5 if bloomed else 3.2)
			draw_arc(Vector2(cx, cy), halo_r, -PI * 0.5, -PI * 0.5 + TAU * _hold_charge, 24, halo_col, 2.4 if bloomed else 1.8, true)
			if bloomed:
				draw_circle(Vector2(cx, cy), radius * 0.92, Color(0.95, 0.72, 0.28, 0.18))

		# Center hollow dot
		draw_circle(Vector2(cx, cy), 2.3, paper_col)
		draw_arc(Vector2(cx, cy), 2.3, 0.0, TAU, 16, ink_secondary, 1.1, true)

		# Tap dot (•) vs Hold wavy ink tail (•〰)
		var ry: float = cy + radius + 9.0
		var tail_len: float = 24.0 if _compact else 36.0
		if is_hold:
			var dot_x: float = cx - tail_len * 0.35
			draw_circle(Vector2(dot_x, ry), 3.1, rhythm_col)
			_draw_wavy_ink_tail(dot_x + 4.0, cx + tail_len * 0.58, ry, rhythm_col, tail_width)
		else:
			draw_circle(Vector2(cx, ry), 3.2, rhythm_col)

		if _show_sub_labels:
			var font: Font = ThemeDB.fallback_font
			if font != null:
				var word: String = get_direction_word(dir_val)
				var beat_word: String = "Hold" if is_hold else "Tap"
				var label_txt: String = "%s · %s" % [word, beat_word]
				var font_size: int = 9 if _compact else 10
				var text_w: float = font.get_string_size(label_txt, HORIZONTAL_ALIGNMENT_LEFT, -1.0, font_size).x
				draw_string(
					font,
					Vector2(cx - text_w * 0.5, draw_h - 3.0),
					label_txt,
					HORIZONTAL_ALIGNMENT_LEFT,
					-1.0,
					font_size,
					ink_secondary
				)


func _draw_compass_frame(cx: float, cy: float, radius: float, eight_dir: bool, ink_faint: Color) -> void:
	var fill_col: Color = Color(ink_faint.r, ink_faint.g, ink_faint.b, 0.06)
	var diamond: PackedVector2Array = PackedVector2Array([
		Vector2(cx, cy - radius),
		Vector2(cx + radius, cy),
		Vector2(cx, cy + radius),
		Vector2(cx - radius, cy),
	])
	draw_colored_polygon(diamond, fill_col)

	var outline: PackedVector2Array = PackedVector2Array([
		Vector2(cx, cy - radius),
		Vector2(cx + radius, cy),
		Vector2(cx, cy + radius),
		Vector2(cx - radius, cy),
		Vector2(cx, cy - radius),
	])
	draw_polyline(outline, ink_faint, 1.25, true)

	# Cardinal crosshairs
	draw_line(Vector2(cx, cy - radius + 3.0), Vector2(cx, cy + radius - 3.0), ink_faint, 0.85, true)
	draw_line(Vector2(cx - radius + 3.0, cy), Vector2(cx + radius - 3.0, cy), ink_faint, 0.85, true)

	if eight_dir:
		var diag_r: float = radius * 0.72
		var diag_diamond: PackedVector2Array = PackedVector2Array([
			Vector2(cx + diag_r, cy - diag_r),
			Vector2(cx + diag_r, cy + diag_r),
			Vector2(cx - diag_r, cy + diag_r),
			Vector2(cx - diag_r, cy - diag_r),
			Vector2(cx + diag_r, cy - diag_r),
		])
		draw_polyline(diag_diamond, Color(ink_faint.r, ink_faint.g, ink_faint.b, ink_faint.a * 0.75), 0.9, true)
		draw_line(Vector2(cx - diag_r + 2.0, cy - diag_r + 2.0), Vector2(cx + diag_r - 2.0, cy + diag_r - 2.0), ink_faint, 0.75, true)
		draw_line(Vector2(cx + diag_r - 2.0, cy - diag_r + 2.0), Vector2(cx - diag_r + 2.0, cy + diag_r - 2.0), ink_faint, 0.75, true)


func _draw_directional_tip(cx: float, cy: float, radius: float, dir_val: MotifDefinition.NoteDirection, tip_col: Color) -> void:
	var angle_rad: float = _direction_to_angle_rad(dir_val)
	var is_diagonal: bool = int(dir_val) >= int(MotifDefinition.NoteDirection.NE)
	var tip_len: float = radius * (0.96 if is_diagonal else 1.0)
	var inner_dist: float = radius * 0.48
	var shoulder_spread_rad: float = 0.42 if is_diagonal else 0.78539816339

	var center: Vector2 = Vector2(cx, cy)
	var tip: Vector2 = center + Vector2(cos(angle_rad), sin(angle_rad)) * tip_len
	var left_shoulder: Vector2 = center + Vector2(cos(angle_rad - shoulder_spread_rad), sin(angle_rad - shoulder_spread_rad)) * inner_dist
	var right_shoulder: Vector2 = center + Vector2(cos(angle_rad + shoulder_spread_rad), sin(angle_rad + shoulder_spread_rad)) * inner_dist

	var poly: PackedVector2Array = PackedVector2Array([
		tip,
		right_shoulder,
		center,
		left_shoulder,
	])
	draw_colored_polygon(poly, tip_col)


func _direction_to_angle_rad(dir_val: MotifDefinition.NoteDirection) -> float:
	match dir_val:
		MotifDefinition.NoteDirection.NORTH:
			return -PI * 0.5
		MotifDefinition.NoteDirection.EAST:
			return 0.0
		MotifDefinition.NoteDirection.SOUTH:
			return PI * 0.5
		MotifDefinition.NoteDirection.WEST:
			return PI
		MotifDefinition.NoteDirection.NE:
			return -PI * 0.25
		MotifDefinition.NoteDirection.SE:
			return PI * 0.25
		MotifDefinition.NoteDirection.SW:
			return PI * 0.75
		MotifDefinition.NoteDirection.NW:
			return -PI * 0.75
	return -PI * 0.5


func _draw_wavy_ink_tail(start_x: float, end_x: float, base_y: float, col: Color, width: float) -> void:
	var pts: PackedVector2Array = PackedVector2Array()
	var steps: int = 12
	var span: float = maxf(4.0, end_x - start_x)
	for i: int in range(steps + 1):
		var t: float = float(i) / float(steps)
		var x: float = start_x + span * t
		var y: float = base_y - sin(t * TAU * 1.15) * 2.6
		pts.append(Vector2(x, y))
	draw_polyline(pts, col, width, true)


func _draw_dashed_horizontal(x0: float, x1: float, y: float, col: Color, dash_len: float, gap_len: float, width: float) -> void:
	var x: float = x0
	while x < x1:
		var seg_end: float = minf(x + dash_len, x1)
		draw_line(Vector2(x, y), Vector2(seg_end, y), col, width, true)
		x += dash_len + gap_len
