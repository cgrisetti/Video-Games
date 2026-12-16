class_name QuickBookmarkView
extends Control

## Tier 1 Ultra-Minimal Post-Fog Quick Bookmark leaf (docs/mockups/folio_800p.html v3, ADR-009).
## Strictly <= 25% viewport width (286 px default @ 1280x800 = 22.3%), lower-left anchor,
## warm amber at hearths / cool slate in mist, auto-tucks cleanly on hazard.

signal full_folio_requested()

const DEFAULT_WIDTH_PX: float = 286.0
const MAX_VIEWPORT_WIDTH_RATIO: float = 0.25
const LEFT_MARGIN_PX: float = 26.0
const BOTTOM_MARGIN_PX: float = 26.0
const TUCK_OFFSET_Y_PX: float = 165.0
const SONG_MATCH_GLOW_DURATION_SEC: float = 1.6
const CYCLE_PEEK_DURATION_SEC: float = 3.2

## Cool Moor Mist Palette
const MIST_PAPER: Color = Color(0.831, 0.808, 0.757, 0.97)
const MIST_STAIN: Color = Color(0.345, 0.376, 0.384, 0.16)
const MIST_BORDER: Color = Color(0.227, 0.243, 0.251, 0.38)
const MIST_INK_PRIMARY: Color = Color(0.133, 0.145, 0.157, 1.0)
const MIST_INK_SECONDARY: Color = Color(0.290, 0.310, 0.329, 1.0)
const MIST_INK_FAINT: Color = Color(0.133, 0.145, 0.157, 0.22)
const MIST_THREAD: Color = Color(0.561, 0.227, 0.141, 0.65)

## Warm Hearth Palette
const HEARTH_PAPER: Color = Color(0.906, 0.847, 0.745, 0.98)
const HEARTH_STAIN: Color = Color(0.569, 0.361, 0.165, 0.16)
const HEARTH_BORDER: Color = Color(0.494, 0.322, 0.173, 0.42)
const HEARTH_INK_PRIMARY: Color = Color(0.165, 0.125, 0.094, 1.0)
const HEARTH_INK_SECONDARY: Color = Color(0.361, 0.282, 0.220, 1.0)
const HEARTH_INK_FAINT: Color = Color(0.165, 0.125, 0.094, 0.22)
const HEARTH_THREAD: Color = Color(0.651, 0.239, 0.118, 0.72)

const LINKED_BORDER_ACCENT: Color = Color(0.698, 0.400, 0.180, 0.65)
const MATCHED_GLOW_ACCENT: Color = Color(0.922, 0.698, 0.337, 0.85)


class _WaxSealBadge:
	extends Control

	func _init() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		custom_minimum_size = Vector2(18.0, 18.0)
		size = Vector2(18.0, 18.0)
		tooltip_text = "Crafted tool carried on belt"

	func _draw() -> void:
		var center: Vector2 = size * 0.5
		var outer_r: float = minf(size.x, size.y) * 0.46
		# Subtle drop shadow
		draw_circle(center + Vector2(0.0, 1.0), outer_r, Color(0.0, 0.0, 0.0, 0.28))
		# Crimson-russet wax seal body
		draw_circle(center, outer_r, Color(0.545, 0.200, 0.114, 1.0))
		draw_circle(center + Vector2(-1.6, -1.6), outer_r * 0.55, Color(0.745, 0.400, 0.227, 0.65))
		# Tiny stamped cord loop inside seal
		var cord_pts: PackedVector2Array = PackedVector2Array([
			center + Vector2(-4.0, 1.0),
			center + Vector2(-2.0, -2.5),
			center + Vector2(2.0, -2.5),
			center + Vector2(4.0, 1.0),
			center + Vector2(0.0, 3.0),
			center + Vector2(-4.0, 1.0),
		])
		draw_polyline(cord_pts, Color(0.969, 0.875, 0.761, 0.92), 1.2, true)


class _SongDeckPips:
	extends Control

	var slot_count: int = 0
	var active_index: int = -1
	var is_hearth: bool = false

	func _init() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		visible = false
		custom_minimum_size = Vector2.ZERO

	func set_slots(total_slots: int, active_idx: int) -> void:
		slot_count = clampi(total_slots, 0, WorldState.MAX_PINNED_SONGS)
		if slot_count <= 0:
			active_index = -1
			visible = false
			custom_minimum_size = Vector2.ZERO
			size = Vector2.ZERO
		else:
			active_index = active_idx if (active_idx >= 0 and active_idx < slot_count) else 0
			visible = true
			var width_px: float = float(slot_count) * 10.0 + 2.0
			custom_minimum_size = Vector2(width_px, 16.0)
			size = custom_minimum_size
		queue_redraw()

	func _draw() -> void:
		if slot_count <= 0:
			return
		var ink_primary: Color = HEARTH_INK_PRIMARY if is_hearth else MIST_INK_PRIMARY
		var ink_secondary: Color = HEARTH_INK_SECONDARY if is_hearth else MIST_INK_SECONDARY
		var cy: float = size.y * 0.5
		var r: float = 3.1
		for i: int in range(slot_count):
			var cx: float = 6.0 + float(i) * 10.0
			var diamond: PackedVector2Array = PackedVector2Array([
				Vector2(cx, cy - r),
				Vector2(cx + r, cy),
				Vector2(cx, cy + r),
				Vector2(cx - r, cy),
			])
			var outline: PackedVector2Array = PackedVector2Array([
				diamond[0], diamond[1], diamond[2], diamond[3], diamond[0],
			])
			if i == active_index:
				draw_colored_polygon(diamond, ink_primary)
				draw_polyline(outline, ink_primary, 1.0, true)
			else:
				draw_colored_polygon(diamond, Color(ink_secondary.r, ink_secondary.g, ink_secondary.b, 0.10))
				draw_polyline(outline, ink_secondary, 1.15, true)


var is_tucked: bool = false
var is_hazard_tucked: bool = false
var is_hearth_palette: bool = false
var is_plan_linked: bool = false
var cycle_peek_remaining_sec: float = 0.0

var song_title_label: Label = null
var song_deck_pips: Control = null
var diamond_renderer: CompassDiamondRenderer = null
var note_label: Label = null
var wax_seal_indicator: Control = null

var _song_deck_pips: _SongDeckPips = null

var _user_open: bool = false
var _instrument_peeking: bool = false
var _spread_suppressed: bool = false
var _modal_suppressed: bool = false
var _ribbon_sep_top: ColorRect = null
var _ribbon_sep_bottom: ColorRect = null
var _base_anchor_pos: Vector2 = Vector2(LEFT_MARGIN_PX, 620.0)
var _song_match_glow_remaining: float = 0.0
var _last_viewport_size: Vector2 = Vector2(1280.0, 800.0)


func _init() -> void:
	name = "QuickBookmarkView"
	mouse_filter = Control.MOUSE_FILTER_STOP
	clip_contents = true
	_build_ui()


func _ready() -> void:
	_build_ui()
	var vp: Viewport = get_viewport()
	if vp != null:
		apply_viewport_layout(vp.get_visible_rect().size)
	else:
		apply_viewport_layout(_last_viewport_size)
	_apply_palette()
	_sync_tuck_visuals()


func _process(delta: float) -> void:
	step_cycle_peek(delta)
	if _song_match_glow_remaining > 0.0:
		_song_match_glow_remaining = maxf(0.0, _song_match_glow_remaining - delta)
		queue_redraw()
	if diamond_renderer != null:
		var charge: float = InputRouter.get_strum_hold_progress() if InputRouter.is_strum_holding() else 0.0
		diamond_renderer.set_hold_charge(charge)


func _gui_input(event: InputEvent) -> void:
	if is_tucked or _instrument_peeking or cycle_peek_remaining_sec > 0.0:
		return
	if event is InputEventMouseButton:
		var mb: InputEventMouseButton = event as InputEventMouseButton
		if mb.pressed and mb.button_index == MOUSE_BUTTON_LEFT:
			full_folio_requested.emit()
			accept_event()


func compute_clamped_width(viewport_width: float) -> float:
	var max_allowed: float = floorf(maxf(0.0, viewport_width) * MAX_VIEWPORT_WIDTH_RATIO)
	return minf(DEFAULT_WIDTH_PX, max_allowed)


func apply_viewport_layout(viewport_size: Vector2) -> void:
	_last_viewport_size = viewport_size
	var clamped_w: float = compute_clamped_width(viewport_size.x)
	custom_minimum_size = Vector2(clamped_w, 158.0)
	var target_h: float = maxf(get_combined_minimum_size().y + 10.0, 158.0)
	size = Vector2(clamped_w, target_h)
	_base_anchor_pos = Vector2(
		LEFT_MARGIN_PX,
		maxf(0.0, viewport_size.y - target_h - BOTTOM_MARGIN_PX)
	)
	_sync_tuck_visuals()
	queue_redraw()


func set_hazard_tucked(tucked: bool) -> void:
	is_hazard_tucked = tucked
	_recompute_tucked_state()


func set_user_open(open: bool) -> void:
	_user_open = open
	_recompute_tucked_state()


func set_instrument_peeking(peeking: bool) -> void:
	_instrument_peeking = peeking
	_recompute_tucked_state()


func set_spread_suppressed(suppressed: bool) -> void:
	_spread_suppressed = suppressed
	_recompute_tucked_state()


func set_modal_suppressed(suppressed: bool) -> void:
	_modal_suppressed = suppressed
	_recompute_tucked_state()


func set_hearth_palette(at_hearth: bool) -> void:
	if is_hearth_palette == at_hearth:
		return
	is_hearth_palette = at_hearth
	_apply_palette()


func set_matched_note_count(count: int) -> void:
	if diamond_renderer != null:
		diamond_renderer.set_matched_count(count)


func set_song_deck_slots(total_slots: int, active_idx: int) -> void:
	_build_ui()
	if _song_deck_pips != null:
		_song_deck_pips.set_slots(total_slots, active_idx)


func get_song_pip_count() -> int:
	return _song_deck_pips.slot_count if _song_deck_pips != null else 0


func get_active_song_pip_index() -> int:
	return _song_deck_pips.active_index if _song_deck_pips != null else -1


func trigger_song_matched_glow() -> void:
	_song_match_glow_remaining = SONG_MATCH_GLOW_DURATION_SEC
	queue_redraw()


func trigger_cycle_peek(duration_sec: float = CYCLE_PEEK_DURATION_SEC) -> void:
	cycle_peek_remaining_sec = maxf(0.0, duration_sec)
	_recompute_tucked_state()
	queue_redraw()


func step_cycle_peek(delta: float) -> void:
	if cycle_peek_remaining_sec <= 0.0:
		return
	cycle_peek_remaining_sec = maxf(0.0, cycle_peek_remaining_sec - maxf(0.0, delta))
	if cycle_peek_remaining_sec <= 0.0:
		_recompute_tucked_state()


func apply_state(
	active_motif: MotifDefinition,
	bookmarked_entry: FolioEntry,
	belt_item_id: StringName,
	at_hearth: bool,
	plan_linked: bool = false
) -> void:
	_build_ui()
	is_hearth_palette = at_hearth
	is_plan_linked = plan_linked

	if active_motif != null:
		song_title_label.text = active_motif.display_title
		diamond_renderer.set_motif(active_motif, true)
	else:
		song_title_label.text = "No Active Song"
		diamond_renderer.set_motif(null, true)

	if bookmarked_entry != null and not bookmarked_entry.quick_page_summary.strip_edges().is_empty():
		note_label.text = "\"%s\"" % bookmarked_entry.quick_page_summary.strip_edges()
	elif bookmarked_entry != null and not bookmarked_entry.title.strip_edges().is_empty():
		note_label.text = "\"%s\"" % bookmarked_entry.title.strip_edges()
	else:
		note_label.text = "\"Bookmark a note in your field journal.\""

	wax_seal_indicator.visible = belt_item_id != &""
	_apply_palette()
	apply_viewport_layout(_last_viewport_size)


func get_displayed_texts() -> Array[String]:
	var texts: Array[String] = []
	if song_title_label != null:
		texts.append(song_title_label.text)
	if note_label != null:
		texts.append(note_label.text)
	return texts


func _recompute_tucked_state() -> void:
	if _spread_suppressed or _modal_suppressed:
		is_tucked = true
	elif _instrument_peeking or cycle_peek_remaining_sec > 0.0:
		# Actively bracing the harp (Q/LB) or cycling active song (R/D-Pad Right)
		# must always peel the Quick Bookmark leaf open, including during active hazards.
		is_tucked = false
	else:
		is_tucked = is_hazard_tucked or (not _user_open)
	_sync_tuck_visuals()


func _sync_tuck_visuals() -> void:
	if is_tucked:
		position = _base_anchor_pos + Vector2(0.0, TUCK_OFFSET_Y_PX)
		modulate = Color(1.0, 1.0, 1.0, 0.0)
		mouse_filter = Control.MOUSE_FILTER_IGNORE
	else:
		position = _base_anchor_pos
		modulate = Color(1.0, 1.0, 1.0, 1.0)
		var is_ephemeral_peek: bool = _instrument_peeking or cycle_peek_remaining_sec > 0.0
		mouse_filter = Control.MOUSE_FILTER_IGNORE if is_ephemeral_peek else Control.MOUSE_FILTER_STOP


func _build_ui() -> void:
	if song_title_label != null:
		return

	var margin: MarginContainer = MarginContainer.new()
	margin.name = "Margin"
	margin.mouse_filter = Control.MOUSE_FILTER_IGNORE
	margin.set_anchors_preset(Control.PRESET_FULL_RECT)
	margin.add_theme_constant_override("margin_left", 18)
	margin.add_theme_constant_override("margin_right", 14)
	margin.add_theme_constant_override("margin_top", 11)
	margin.add_theme_constant_override("margin_bottom", 11)
	add_child(margin)

	var vbox: VBoxContainer = VBoxContainer.new()
	vbox.name = "ContentVBox"
	vbox.mouse_filter = Control.MOUSE_FILTER_IGNORE
	vbox.add_theme_constant_override("separation", 5)
	margin.add_child(vbox)

	# Header row: Active Song title + charcoal deck slot pips + tiny crimson wax-seal indicator
	var header: HBoxContainer = HBoxContainer.new()
	header.name = "HeaderRow"
	header.mouse_filter = Control.MOUSE_FILTER_IGNORE
	header.alignment = BoxContainer.ALIGNMENT_CENTER
	header.add_theme_constant_override("separation", 6)
	vbox.add_child(header)

	song_title_label = Label.new()
	song_title_label.name = "SongTitleLabel"
	song_title_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	song_title_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	song_title_label.clip_text = true
	song_title_label.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	song_title_label.add_theme_font_size_override("font_size", 12)
	song_title_label.text = "No Active Song"
	header.add_child(song_title_label)

	_song_deck_pips = _SongDeckPips.new()
	_song_deck_pips.name = "SongDeckPips"
	song_deck_pips = _song_deck_pips
	header.add_child(_song_deck_pips)

	wax_seal_indicator = _WaxSealBadge.new()
	wax_seal_indicator.name = "WaxSealIndicator"
	wax_seal_indicator.visible = false
	header.add_child(wax_seal_indicator)

	# Hairline divider above Compass Diamond ribbon
	_ribbon_sep_top = ColorRect.new()
	_ribbon_sep_top.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_ribbon_sep_top.custom_minimum_size = Vector2(0.0, 1.0)
	vbox.add_child(_ribbon_sep_top)

	# Compact CompassDiamondRenderer
	diamond_renderer = CompassDiamondRenderer.new()
	diamond_renderer.name = "CompactCompassDiamonds"
	diamond_renderer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	vbox.add_child(diamond_renderer)

	# Hairline divider below Compass Diamond ribbon
	_ribbon_sep_bottom = ColorRect.new()
	_ribbon_sep_bottom.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_ribbon_sep_bottom.custom_minimum_size = Vector2(0.0, 1.0)
	vbox.add_child(_ribbon_sep_bottom)

	# Crisp 5-8 word Bookmarked Note
	note_label = Label.new()
	note_label.name = "BookmarkedNoteLabel"
	note_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	note_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	note_label.add_theme_font_size_override("font_size", 13)
	note_label.text = "\"Bookmark a note in your field journal.\""
	vbox.add_child(note_label)


func _apply_palette() -> void:
	var ink_primary: Color = HEARTH_INK_PRIMARY if is_hearth_palette else MIST_INK_PRIMARY
	var ink_secondary: Color = HEARTH_INK_SECONDARY if is_hearth_palette else MIST_INK_SECONDARY
	var ink_faint: Color = HEARTH_INK_FAINT if is_hearth_palette else MIST_INK_FAINT

	if song_title_label != null:
		song_title_label.add_theme_color_override("font_color", ink_secondary)
	if note_label != null:
		note_label.add_theme_color_override("font_color", ink_primary)
	if _ribbon_sep_top != null:
		_ribbon_sep_top.color = ink_faint
	if _ribbon_sep_bottom != null:
		_ribbon_sep_bottom.color = ink_faint
	if diamond_renderer != null:
		diamond_renderer.set_hearth_palette(is_hearth_palette)
	if _song_deck_pips != null:
		_song_deck_pips.is_hearth = is_hearth_palette
		_song_deck_pips.queue_redraw()
	queue_redraw()


func _draw() -> void:
	var rect: Rect2 = Rect2(Vector2.ZERO, size)
	var paper_col: Color = HEARTH_PAPER if is_hearth_palette else MIST_PAPER
	var stain_col: Color = HEARTH_STAIN if is_hearth_palette else MIST_STAIN
	var border_col: Color = HEARTH_BORDER if is_hearth_palette else MIST_BORDER
	var thread_col: Color = HEARTH_THREAD if is_hearth_palette else MIST_THREAD

	# Damp salt-stained vellum base (clipped cleanly inside leaf bounds)
	draw_rect(rect, paper_col, true)

	# Subtle salt stains at opposing corners
	draw_circle(Vector2(size.x * 0.16, size.y * 0.22), size.x * 0.20, stain_col)
	draw_circle(Vector2(size.x * 0.84, size.y * 0.80), size.x * 0.22, stain_col)

	# Left spine ink tint
	draw_rect(Rect2(Vector2.ZERO, Vector2(3.0, size.y)), Color(0.36, 0.27, 0.19, 0.18), true)

	# Stitched bookmark thread along left margin
	var y: float = 12.0
	var y_end: float = maxf(12.0, size.y - 12.0)
	while y < y_end:
		var seg_end: float = minf(y + 6.0, y_end)
		draw_line(Vector2(8.0, y), Vector2(8.0, seg_end), thread_col, 2.0, true)
		y += 10.0

	# Dog-eared top-right paper fold
	var fold: float = 16.0
	var fold_bg: PackedVector2Array = PackedVector2Array([
		Vector2(size.x - fold, 0.0),
		Vector2(size.x, 0.0),
		Vector2(size.x, fold),
	])
	draw_colored_polygon(fold_bg, Color(0.08, 0.10, 0.12, 0.24))
	var fold_crease: PackedVector2Array = PackedVector2Array([
		Vector2(size.x - fold, 0.0),
		Vector2(size.x - fold, fold),
		Vector2(size.x, fold),
	])
	draw_colored_polygon(fold_crease, Color(1.0, 0.98, 0.94, 0.26))

	# Outer border (accented when Fireside Plan is linked or song just matched)
	if _song_match_glow_remaining > 0.0:
		var glow_t: float = clampf(_song_match_glow_remaining / SONG_MATCH_GLOW_DURATION_SEC, 0.0, 1.0)
		var glow_col: Color = Color(MATCHED_GLOW_ACCENT.r, MATCHED_GLOW_ACCENT.g, MATCHED_GLOW_ACCENT.b, glow_t)
		draw_rect(rect, glow_col, false, 2.5)
	elif is_plan_linked:
		draw_rect(rect, LINKED_BORDER_ACCENT, false, 1.6)
	else:
		draw_rect(rect, border_col, false, 1.2)
