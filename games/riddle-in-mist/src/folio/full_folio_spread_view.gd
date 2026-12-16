class_name FullFolioSpreadView
extends Control

## Tier 2 Non-Pausing Full Folio Spread (docs/mockups/folio_800p.html v3, ADR-009).
## Centered 2-page spread (1030x656, scaled/clamped inside 1280x800) with damp vellum styling,
## 3 distinct human verbs (Bookmark Note, Carry on Belt, toggle up to 4 Active Songs — ADR-017), and Fireside Plan.

const BASE_BOOK_WIDTH: float = 1030.0
const BASE_BOOK_HEIGHT: float = 656.0
const VIEWPORT_MARGIN_X: float = 40.0
const VIEWPORT_MARGIN_Y: float = 44.0

const DEFAULT_RECIPE_ID: StringName = &"recipe_rowan_ash_cord"
const DEFAULT_BELT_TOOL_ID: StringName = &"rowan_ash_waxed_cord"
const UNBINDING_MOTIF_ID: StringName = &"motif_loch_mor_unbinding"
const LINKABLE_CLUE_IDS: Array[StringName] = [
	&"clue_pulled_under",
	&"clue_star_water",
]

const VERB_BOOKMARK_IDLE: String = "Bookmark Note"
const VERB_BOOKMARK_ACTIVE: String = "Bookmarked"
const VERB_BELT_IDLE: String = "Carry on Belt"
const VERB_BELT_ACTIVE: String = "On Belt"
const VERB_SONG_IDLE: String = "Add to Active Songs"
const VERB_SONG_ACTIVE: String = "Active Song"

const FALLBACK_CONNECTED_NOTE: String = "Stand on dry stone and play the Calling Song. When the wave calms and it nears shore, use the Rowan-Ash Cord on your belt to break its disguise—then play the Unbinding Song before the water rises again."

## Cool Moor Mist Palette
const MIST_PAPER: Color = Color(0.831, 0.808, 0.757, 1.0)
const MIST_STAIN: Color = Color(0.345, 0.376, 0.384, 0.14)
const MIST_INK_PRIMARY: Color = Color(0.133, 0.145, 0.157, 1.0)
const MIST_INK_SECONDARY: Color = Color(0.290, 0.310, 0.329, 1.0)
const MIST_INK_FAINT: Color = Color(0.133, 0.145, 0.157, 0.22)
const MIST_INK_ACCENT: Color = Color(0.478, 0.231, 0.133, 1.0)
const MIST_THREAD: Color = Color(0.561, 0.227, 0.141, 0.82)

## Warm Hearth Palette
const HEARTH_PAPER: Color = Color(0.906, 0.847, 0.745, 1.0)
const HEARTH_STAIN: Color = Color(0.569, 0.361, 0.165, 0.15)
const HEARTH_INK_PRIMARY: Color = Color(0.165, 0.125, 0.094, 1.0)
const HEARTH_INK_SECONDARY: Color = Color(0.361, 0.282, 0.220, 1.0)
const HEARTH_INK_FAINT: Color = Color(0.165, 0.125, 0.094, 0.22)
const HEARTH_INK_ACCENT: Color = Color(0.580, 0.227, 0.102, 1.0)
const HEARTH_THREAD: Color = Color(0.651, 0.239, 0.118, 0.88)


class _BookVellumSurface:
	extends Control

	var is_hearth: bool = false

	func _init() -> void:
		mouse_filter = Control.MOUSE_FILTER_STOP

	func _draw() -> void:
		var paper_col: Color = HEARTH_PAPER if is_hearth else MIST_PAPER
		var stain_col: Color = HEARTH_STAIN if is_hearth else MIST_STAIN
		var ink_faint: Color = HEARTH_INK_FAINT if is_hearth else MIST_INK_FAINT

		# Outer leather cover rim
		draw_rect(Rect2(Vector2(-8.0, -8.0), size + Vector2(16.0, 16.0)), Color(0.125, 0.090, 0.071, 1.0), true)
		draw_rect(Rect2(Vector2(-6.0, -6.0), size + Vector2(12.0, 12.0)), Color(0.227, 0.176, 0.141, 1.0), true)

		# Damp vellum paper spread
		draw_rect(Rect2(Vector2.ZERO, size), paper_col, true)
		draw_circle(Vector2(size.x * 0.12, size.y * 0.18), size.y * 0.26, stain_col)
		draw_circle(Vector2(size.x * 0.88, size.y * 0.84), size.y * 0.28, stain_col)
		draw_circle(Vector2(size.x * 0.50, size.y * 0.45), size.y * 0.32, Color(1.0, 0.96, 0.88, 0.08 if is_hearth else 0.04))

		# Center book spine crease shadow
		var mid_x: float = size.x * 0.5
		draw_rect(Rect2(Vector2(mid_x - 16.0, 0.0), Vector2(32.0, size.y)), Color(0.10, 0.08, 0.06, 0.10), true)
		draw_rect(Rect2(Vector2(mid_x - 6.0, 0.0), Vector2(12.0, size.y)), Color(0.08, 0.06, 0.04, 0.16), true)
		draw_line(Vector2(mid_x, 0.0), Vector2(mid_x, size.y), ink_faint, 1.2, true)


class _CharcoalSketchCanvas:
	extends Control

	var clue_id: StringName = &"clue_pulled_under"
	var is_hearth: bool = false

	func _init() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		custom_minimum_size = Vector2(380.0, 174.0)

	func set_sketch(entry_id: StringName, hearth_mode: bool) -> void:
		clue_id = entry_id
		is_hearth = hearth_mode
		queue_redraw()

	func _draw() -> void:
		var ink: Color = HEARTH_INK_PRIMARY if is_hearth else MIST_INK_PRIMARY
		var faint: Color = HEARTH_INK_FAINT if is_hearth else MIST_INK_FAINT
		var accent: Color = HEARTH_INK_ACCENT if is_hearth else MIST_INK_ACCENT

		draw_rect(Rect2(Vector2.ZERO, size), Color(0.13, 0.12, 0.10, 0.05), true)
		draw_rect(Rect2(Vector2.ZERO, size), faint, false, 1.0)

		var sx: float = size.x / 420.0
		var sy: float = size.y / 185.0

		match clue_id:
			&"clue_sheep_line":
				_draw_sheep_line_sketch(sx, sy, ink, faint)
			&"clue_star_water":
				_draw_star_water_sketch(sx, sy, ink, faint, accent)
			&"clue_backwards_tracks":
				_draw_backwards_tracks_sketch(sx, sy, ink, faint)
			_:
				_draw_pulled_under_sketch(sx, sy, ink, accent)

	func _draw_sheep_line_sketch(sx: float, sy: float, ink: Color, faint: Color) -> void:
		# Shore wave curve
		var shore: PackedVector2Array = PackedVector2Array([
			Vector2(25.0 * sx, 142.0 * sy),
			Vector2(125.0 * sx, 122.0 * sy),
			Vector2(220.0 * sx, 134.0 * sy),
			Vector2(310.0 * sx, 138.0 * sy),
			Vector2(395.0 * sx, 126.0 * sy),
		])
		draw_polyline(shore, Color(ink.r, ink.g, ink.b, 0.55), 2.0, true)

		# Ring of white stones
		var stone_centers: Array[Vector2] = [
			Vector2(148.0, 128.0),
			Vector2(195.0, 118.0),
			Vector2(242.0, 114.0),
			Vector2(288.0, 122.0),
		]
		for sc: Vector2 in stone_centers:
			_draw_ellipse_outline(Vector2(sc.x * sx, sc.y * sy), 13.0 * sx, 6.0 * sy, ink, 2.0)

		# Sheep silhouette stopped behind stones
		var body: PackedVector2Array = PackedVector2Array([
			Vector2(78.0 * sx, 118.0 * sy),
			Vector2(76.0 * sx, 104.0 * sy),
			Vector2(92.0 * sx, 97.0 * sy),
			Vector2(110.0 * sx, 100.0 * sy),
			Vector2(116.0 * sx, 112.0 * sy),
			Vector2(114.0 * sx, 118.0 * sy),
			Vector2(78.0 * sx, 118.0 * sy),
		])
		draw_polyline(body, ink, 2.0, true)
		draw_line(Vector2(84.0 * sx, 118.0 * sy), Vector2(82.0 * sx, 132.0 * sy), ink, 1.8, true)
		draw_line(Vector2(94.0 * sx, 118.0 * sy), Vector2(94.0 * sx, 132.0 * sy), ink, 1.8, true)
		draw_line(Vector2(106.0 * sx, 118.0 * sy), Vector2(108.0 * sx, 132.0 * sy), ink, 1.8, true)
		draw_circle(Vector2(118.0 * sx, 107.0 * sy), 4.0 * minf(sx, sy), ink)
		draw_line(Vector2(145.0 * sx, 146.0 * sy), Vector2(360.0 * sx, 146.0 * sy), faint, 1.0, true)

	func _draw_star_water_sketch(sx: float, sy: float, ink: Color, faint: Color, accent: Color) -> void:
		# Overcast clouds above
		var cloud1: PackedVector2Array = PackedVector2Array([
			Vector2(20.0 * sx, 56.0 * sy),
			Vector2(115.0 * sx, 38.0 * sy),
			Vector2(215.0 * sx, 48.0 * sy),
			Vector2(310.0 * sx, 52.0 * sy),
			Vector2(400.0 * sx, 44.0 * sy),
		])
		draw_polyline(cloud1, Color(ink.r, ink.g, ink.b, 0.45), 1.8, true)
		var cloud2: PackedVector2Array = PackedVector2Array([
			Vector2(40.0 * sx, 76.0 * sy),
			Vector2(140.0 * sx, 64.0 * sy),
			Vector2(240.0 * sx, 74.0 * sy),
			Vector2(385.0 * sx, 68.0 * sy),
		])
		draw_polyline(cloud2, faint, 1.4, true)

		# Dark oval pond
		_draw_ellipse_fill(Vector2(210.0 * sx, 128.0 * sy), 156.0 * sx, 36.0 * sy, Color(0.12, 0.14, 0.16, 0.14))
		_draw_ellipse_outline(Vector2(210.0 * sx, 128.0 * sy), 156.0 * sx, 36.0 * sy, ink, 2.2)

		# Reflected winter stars
		_draw_star_cross(Vector2(148.0 * sx, 124.0 * sy), 6.0 * minf(sx, sy), accent)
		_draw_star_cross(Vector2(214.0 * sx, 115.0 * sy), 7.0 * minf(sx, sy), accent)
		_draw_star_cross(Vector2(276.0 * sx, 129.0 * sy), 5.0 * minf(sx, sy), accent)
		draw_circle(Vector2(182.0 * sx, 136.0 * sy), 2.0, accent)
		draw_circle(Vector2(248.0 * sx, 118.0 * sy), 2.0, accent)

	func _draw_backwards_tracks_sketch(sx: float, sy: float, ink: Color, _faint: Color) -> void:
		var rim: PackedVector2Array = PackedVector2Array([
			Vector2(35.0 * sx, 148.0 * sy),
			Vector2(200.0 * sx, 136.0 * sy),
			Vector2(385.0 * sx, 152.0 * sy),
		])
		draw_polyline(rim, Color(ink.r, ink.g, ink.b, 0.5), 2.0, true)

		var prints: Array[Vector2] = [
			Vector2(104.0, 112.0),
			Vector2(174.0, 94.0),
			Vector2(248.0, 82.0),
			Vector2(318.0, 74.0),
		]
		for idx: int in range(prints.size()):
			var p: Vector2 = prints[idx]
			var alpha: float = 0.62 if idx == prints.size() - 1 else 0.95
			var hoof_col: Color = Color(ink.r, ink.g, ink.b, alpha)
			var pts: PackedVector2Array = PackedVector2Array()
			for step: int in range(11):
				var angle: float = lerpf(PI * 0.78, -PI * 0.22, float(step) / 10.0)
				pts.append(Vector2((p.x + cos(angle) * 11.0) * sx, (p.y - sin(angle) * 12.0) * sy))
			draw_polyline(pts, hoof_col, 2.3, true)

	func _draw_pulled_under_sketch(sx: float, sy: float, ink: Color, accent: Color) -> void:
		# Dry rock ledge on left
		var rock: PackedVector2Array = PackedVector2Array([
			Vector2(30.0 * sx, 146.0 * sy),
			Vector2(142.0 * sx, 136.0 * sy),
			Vector2(168.0 * sx, 158.0 * sy),
			Vector2(30.0 * sx, 162.0 * sy),
		])
		draw_colored_polygon(rock, Color(0.16, 0.14, 0.12, 0.14))
		var rock_edge: PackedVector2Array = PackedVector2Array([
			rock[0], rock[1], rock[2], rock[3], rock[0],
		])
		draw_polyline(rock_edge, ink, 2.2, true)

		# Reaching pitch-black horse/wave crest
		var crest: PackedVector2Array = PackedVector2Array([
			Vector2(174.0 * sx, 148.0 * sy),
			Vector2(224.0 * sx, 116.0 * sy),
			Vector2(262.0 * sx, 68.0 * sy),
			Vector2(292.0 * sx, 48.0 * sy),
			Vector2(316.0 * sx, 54.0 * sy),
			Vector2(302.0 * sx, 84.0 * sy),
			Vector2(310.0 * sx, 108.0 * sy),
			Vector2(378.0 * sx, 138.0 * sy),
		])
		draw_polyline(crest, ink, 2.6, true)

		# Tarry drag strands
		var strand1: PackedVector2Array = PackedVector2Array([
			Vector2(254.0 * sx, 88.0 * sy),
			Vector2(232.0 * sx, 104.0 * sy),
			Vector2(220.0 * sx, 126.0 * sy),
		])
		var strand2: PackedVector2Array = PackedVector2Array([
			Vector2(276.0 * sx, 74.0 * sy),
			Vector2(266.0 * sx, 102.0 * sy),
			Vector2(256.0 * sx, 132.0 * sy),
		])
		draw_polyline(strand1, accent, 2.0, true)
		draw_polyline(strand2, accent, 2.0, true)

		# Dark water ripple line
		var water: PackedVector2Array = PackedVector2Array([
			Vector2(168.0 * sx, 152.0 * sy),
			Vector2(232.0 * sx, 142.0 * sy),
			Vector2(296.0 * sx, 154.0 * sy),
			Vector2(396.0 * sx, 148.0 * sy),
		])
		draw_polyline(water, Color(ink.r, ink.g, ink.b, 0.65), 1.8, true)

	func _draw_ellipse_outline(center: Vector2, rx: float, ry: float, col: Color, width: float) -> void:
		var pts: PackedVector2Array = PackedVector2Array()
		var segs: int = 24
		for i: int in range(segs + 1):
			var a: float = (float(i) / float(segs)) * TAU
			pts.append(center + Vector2(cos(a) * rx, sin(a) * ry))
		draw_polyline(pts, col, width, true)

	func _draw_ellipse_fill(center: Vector2, rx: float, ry: float, col: Color) -> void:
		var pts: PackedVector2Array = PackedVector2Array()
		var segs: int = 24
		for i: int in range(segs):
			var a: float = (float(i) / float(segs)) * TAU
			pts.append(center + Vector2(cos(a) * rx, sin(a) * ry))
		draw_colored_polygon(pts, col)

	func _draw_star_cross(center: Vector2, radius: float, col: Color) -> void:
		draw_line(center + Vector2(0.0, -radius), center + Vector2(0.0, radius), col, 1.6, true)
		draw_line(center + Vector2(-radius, 0.0), center + Vector2(radius, 0.0), col, 1.6, true)


class _ToolSketchIcon:
	extends Control

	var is_hearth: bool = false

	func _init() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		custom_minimum_size = Vector2(68.0, 62.0)

	func _draw() -> void:
		var ink: Color = HEARTH_INK_PRIMARY if is_hearth else MIST_INK_PRIMARY
		var accent: Color = HEARTH_INK_ACCENT if is_hearth else MIST_INK_ACCENT
		var thread_col: Color = HEARTH_THREAD if is_hearth else MIST_THREAD

		var sx: float = size.x / 80.0
		var sy: float = size.y / 76.0
		# Iron pot rim + rowan twig + berries + braided waxed cord
		var bowl: PackedVector2Array = PackedVector2Array([
			Vector2(18.0 * sx, 50.0 * sy),
			Vector2(40.0 * sx, 60.0 * sy),
			Vector2(62.0 * sx, 50.0 * sy),
			Vector2(54.0 * sx, 62.0 * sy),
			Vector2(40.0 * sx, 65.0 * sy),
			Vector2(26.0 * sx, 62.0 * sy),
			Vector2(18.0 * sx, 50.0 * sy),
		])
		draw_polyline(bowl, ink, 1.8, true)
		var twig: PackedVector2Array = PackedVector2Array([
			Vector2(24.0 * sx, 44.0 * sy),
			Vector2(36.0 * sx, 26.0 * sy),
			Vector2(58.0 * sx, 14.0 * sy),
		])
		draw_polyline(twig, ink, 1.8, true)
		draw_line(Vector2(35.0 * sx, 30.0 * sy), Vector2(24.0 * sx, 18.0 * sy), ink, 1.4, true)
		draw_line(Vector2(44.0 * sx, 23.0 * sy), Vector2(57.0 * sx, 30.0 * sy), ink, 1.4, true)
		draw_circle(Vector2(52.0 * sx, 18.0 * sy), 2.4, thread_col)
		draw_circle(Vector2(46.0 * sx, 26.0 * sy), 2.1, thread_col)

		var cord: PackedVector2Array = PackedVector2Array([
			Vector2(12.0 * sx, 66.0 * sy),
			Vector2(28.0 * sx, 61.0 * sy),
			Vector2(44.0 * sx, 66.0 * sy),
			Vector2(68.0 * sx, 63.0 * sy),
		])
		draw_polyline(cord, accent, 2.2, true)


class _MarginaliaThreadOverlay:
	extends Control

	var is_linked: bool = false
	var is_hearth: bool = false

	func _init() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		set_anchors_preset(Control.PRESET_FULL_RECT)

	func _draw() -> void:
		if not is_linked:
			return
		var thread_col: Color = HEARTH_THREAD if is_hearth else MIST_THREAD
		var w: float = size.x
		var h: float = size.y
		if w <= 20.0 or h <= 20.0:
			return

		var p0: Vector2 = Vector2(w * 0.16, h * 0.56)
		var c1: Vector2 = Vector2(w * 0.31, h * 0.34)
		var c2: Vector2 = Vector2(w * 0.40, h * 0.36)
		var p1: Vector2 = Vector2(w * 0.50, h * 0.56)
		var c3: Vector2 = Vector2(w * 0.60, h * 0.74)
		var c4: Vector2 = Vector2(w * 0.70, h * 0.72)
		var p2: Vector2 = Vector2(w * 0.84, h * 0.56)

		var pts: PackedVector2Array = PackedVector2Array()
		var segs: int = 16
		for i: int in range(segs + 1):
			var t: float = float(i) / float(segs)
			pts.append(_cubic_bezier(p0, c1, c2, p1, t))
		for j: int in range(1, segs + 1):
			var t2: float = float(j) / float(segs)
			pts.append(_cubic_bezier(p1, c3, c4, p2, t2))

		draw_polyline(pts, thread_col, 1.9, true)
		draw_circle(p0, 3.0, thread_col)
		draw_circle(p1, 3.0, thread_col)
		draw_circle(p2, 3.0, thread_col)

	func _cubic_bezier(a: Vector2, b: Vector2, c: Vector2, d: Vector2, t: float) -> Vector2:
		var u: float = 1.0 - t
		return (u * u * u) * a + (3.0 * u * u * t) * b + (3.0 * u * t * t) * c + (t * t * t) * d


class _SongRowWidgets:
	var motif_id: StringName = &""
	var card_panel: PanelContainer = null
	var title_label: Label = null
	var action_button: Button = null
	var renderer: CompassDiamondRenderer = null


var is_fireside_plan_linked: bool = false
var is_hearth_palette: bool = false
var selected_observation_id: StringName = &""

var _entries: Array[FolioEntry] = []
var _entries_by_id: Dictionary[StringName, FolioEntry] = {}
var _motifs: Array[MotifDefinition] = []
var _motifs_by_id: Dictionary[StringName, MotifDefinition] = {}
var _tool_recipe: HearthRecipe = null

var _backdrop: ColorRect = null
var _book_surface: _BookVellumSurface = null
var _left_kicker_label: Label = null
var _right_kicker_label: Label = null
var _obs_tabs_box: HFlowContainer = null
var _obs_tab_buttons: Dictionary[StringName, Button] = {}
var _sketch_canvas: _CharcoalSketchCanvas = null
var _obs_title_label: Label = null
var _obs_prose_label: Label = null
var _obs_scribble_label: Label = null
var _obs_margin_label: Label = null
var _bookmark_button: Button = null

var _craft_card_panel: PanelContainer = null
var _tool_sketch: _ToolSketchIcon = null
var _tool_title_label: Label = null
var _tool_summary_label: Label = null
var _belt_button: Button = null

var _songs_kicker_label: Label = null
var _songs_counter_label: Label = null
var _legend_label: Label = null
var _motif_stack_box: VBoxContainer = null
var _song_rows: Dictionary[StringName, _SongRowWidgets] = {}

var _plan_panel: PanelContainer = null
var _marginalia_thread: _MarginaliaThreadOverlay = null
var _plan_header_label: Label = null
var _plan_explain_label: Label = null
var _slot_clue_value: Label = null
var _slot_tool_value: Label = null
var _slot_song_value: Label = null
var _connected_note_panel: PanelContainer = null
var _connected_note_label: Label = null
var _footer_whisper_label: Label = null

var _last_emitted_plan_key: String = ""
var _last_viewport_size: Vector2 = Vector2(1280.0, 800.0)


func _init() -> void:
	name = "FullFolioSpreadView"
	mouse_filter = Control.MOUSE_FILTER_STOP
	visible = false
	_build_ui()


func _ready() -> void:
	_build_ui()
	var vp: Viewport = get_viewport()
	if vp != null:
		apply_viewport_layout(vp.get_visible_rect().size)
	else:
		apply_viewport_layout(_last_viewport_size)
	refresh_from_world_state()


func configure_content(
	entries: Array[FolioEntry],
	motifs: Array[MotifDefinition],
	tool_recipe: HearthRecipe
) -> void:
	_build_ui()
	_entries = entries.duplicate()
	_entries_by_id.clear()
	for entry: FolioEntry in _entries:
		if entry != null and entry.entry_id != &"":
			_entries_by_id[entry.entry_id] = entry

	_motifs = motifs.duplicate()
	_motifs_by_id.clear()
	for motif: MotifDefinition in _motifs:
		if motif != null and motif.motif_id != &"":
			_motifs_by_id[motif.motif_id] = motif

	_tool_recipe = tool_recipe

	if selected_observation_id == &"" or not _entries_by_id.has(selected_observation_id):
		if _entries_by_id.has(&"clue_pulled_under"):
			selected_observation_id = &"clue_pulled_under"
		elif not _entries.is_empty():
			selected_observation_id = _entries[0].entry_id
		else:
			selected_observation_id = &""

	_rebuild_observation_tabs()
	_rebuild_song_cards()
	_update_tool_card_content()
	refresh_from_world_state()


func apply_viewport_layout(viewport_size: Vector2) -> void:
	_last_viewport_size = viewport_size
	position = Vector2.ZERO
	size = viewport_size

	if _backdrop != null:
		_backdrop.position = Vector2.ZERO
		_backdrop.size = viewport_size

	if _book_surface != null:
		var avail_w: float = maxf(320.0, viewport_size.x - VIEWPORT_MARGIN_X * 2.0)
		var avail_h: float = maxf(240.0, viewport_size.y - VIEWPORT_MARGIN_Y * 2.0)
		var scale_factor: float = minf(1.0, minf(avail_w / BASE_BOOK_WIDTH, avail_h / BASE_BOOK_HEIGHT))
		_book_surface.size = Vector2(BASE_BOOK_WIDTH, BASE_BOOK_HEIGHT)
		_book_surface.scale = Vector2(scale_factor, scale_factor)
		var scaled_w: float = BASE_BOOK_WIDTH * scale_factor
		var scaled_h: float = BASE_BOOK_HEIGHT * scale_factor
		_book_surface.position = Vector2(
			floorf((viewport_size.x - scaled_w) * 0.5),
			floorf((viewport_size.y - scaled_h) * 0.5)
		)

	if _footer_whisper_label != null:
		_footer_whisper_label.position = Vector2(24.0, maxf(0.0, viewport_size.y - 30.0))
		_footer_whisper_label.size = Vector2(maxf(200.0, viewport_size.x - 48.0), 22.0)


func set_hearth_palette(is_hearth: bool) -> void:
	is_hearth_palette = is_hearth
	_apply_palette()


func select_observation(entry_id: StringName) -> void:
	if not _entries_by_id.has(entry_id):
		return
	selected_observation_id = entry_id
	refresh_from_world_state()


func press_bookmark_note() -> void:
	if selected_observation_id == &"":
		return
	WorldState.set_bookmarked_clue(selected_observation_id)
	refresh_from_world_state()


func press_carry_on_belt() -> void:
	var target_tool_id: StringName = _get_belt_tool_item_id()
	if WorldState.equipped_belt_item_id == target_tool_id:
		WorldState.set_belt_tool(&"")
	else:
		WorldState.set_belt_tool(target_tool_id)
	refresh_from_world_state()


func press_toggle_active_song(motif_id: StringName) -> bool:
	if motif_id == &"" or not _motifs_by_id.has(motif_id):
		return false
	var changed: bool = WorldState.toggle_pinned_song(motif_id)
	refresh_from_world_state()
	return changed


func press_set_active_song(motif_id: StringName) -> void:
	var _changed: bool = press_toggle_active_song(motif_id)


func refresh_from_world_state() -> void:
	_build_ui()
	is_hearth_palette = WorldState.is_at_hearth

	# Left Page: selected observation
	var sel_entry: FolioEntry = _entries_by_id[selected_observation_id] if _entries_by_id.has(selected_observation_id) else null
	if sel_entry == null and not _entries.is_empty():
		sel_entry = _entries[0]
		selected_observation_id = sel_entry.entry_id

	for entry_id: StringName in _obs_tab_buttons.keys():
		var tab_btn: Button = _obs_tab_buttons[entry_id]
		var tab_entry: FolioEntry = _entries_by_id[entry_id]
		var short_label: String = _short_tab_label(tab_entry)
		if entry_id == WorldState.bookmarked_clue_id:
			tab_btn.text = "%s •" % short_label
		else:
			tab_btn.text = short_label
		tab_btn.button_pressed = (entry_id == selected_observation_id)

	if sel_entry != null:
		_sketch_canvas.set_sketch(sel_entry.entry_id, is_hearth_palette)
		_obs_title_label.text = sel_entry.title
		_obs_prose_label.text = sel_entry.prose_body
		_obs_scribble_label.text = "\"%s\"" % sel_entry.quick_page_summary
		_obs_margin_label.text = sel_entry.margin_note
		var is_bookmarked: bool = WorldState.bookmarked_clue_id == sel_entry.entry_id
		_bookmark_button.text = VERB_BOOKMARK_ACTIVE if is_bookmarked else VERB_BOOKMARK_IDLE
		_bookmark_button.disabled = false
	else:
		_obs_title_label.text = "No Observations Logged"
		_obs_prose_label.text = "Explore the glen and take a quiet look at the shore to record observations here."
		_obs_scribble_label.text = ""
		_obs_margin_label.text = ""
		_bookmark_button.text = VERB_BOOKMARK_IDLE
		_bookmark_button.disabled = true

	# Right Page: Crafted Tool
	var tool_item_id: StringName = _get_belt_tool_item_id()
	var is_tool_equipped: bool = WorldState.equipped_belt_item_id == tool_item_id
	_belt_button.text = VERB_BELT_ACTIVE if is_tool_equipped else VERB_BELT_IDLE

	# Right Page: Remembered Songs (ADR-017: Toggle up to 4 Active Songs)
	if _songs_counter_label != null:
		_songs_counter_label.text = "Active Songs (%d / %d)" % [
			WorldState.pinned_song_ids.size(),
			WorldState.MAX_PINNED_SONGS,
		]
	for motif_id: StringName in _song_rows.keys():
		var row: _SongRowWidgets = _song_rows[motif_id]
		var is_pinned_song: bool = WorldState.is_song_pinned(motif_id) or (WorldState.pinned_song_ids.is_empty() and WorldState.active_song_id == motif_id)
		row.action_button.text = VERB_SONG_ACTIVE if is_pinned_song else VERB_SONG_IDLE
		row.renderer.set_hearth_palette(is_hearth_palette)

	# Right Page: Fireside Plan
	var bookmarked_entry: FolioEntry = _entries_by_id[WorldState.bookmarked_clue_id] if _entries_by_id.has(WorldState.bookmarked_clue_id) else null
	var active_motif: MotifDefinition = _motifs_by_id[WorldState.active_song_id] if _motifs_by_id.has(WorldState.active_song_id) else null
	if active_motif == null and not WorldState.pinned_song_ids.is_empty():
		var first_pinned: StringName = WorldState.pinned_song_ids[0]
		if _motifs_by_id.has(first_pinned):
			active_motif = _motifs_by_id[first_pinned]

	_slot_clue_value.text = bookmarked_entry.title if bookmarked_entry != null else "None chosen"
	_slot_tool_value.text = _get_belt_tool_display_name() if is_tool_equipped else "Nothing carried"
	if active_motif != null:
		if WorldState.pinned_song_ids.size() > 1:
			_slot_song_value.text = "%s (+%d)" % [active_motif.display_title, WorldState.pinned_song_ids.size() - 1]
		else:
			_slot_song_value.text = active_motif.display_title
	else:
		_slot_song_value.text = "None chosen"

	var at_hearth: bool = WorldState.is_at_hearth
	if at_hearth:
		_plan_header_label.text = "FIRESIDE PLAN"
		_plan_explain_label.text = "Choose your Bookmarked Clue, Belt Tool, and Active Songs by the fire to link your plan together."
		_footer_whisper_label.text = "Firelight warms the room · World stays live"
	else:
		_plan_header_label.text = "FIRESIDE PLAN (Sit by a warm fireplace to connect)"
		_plan_explain_label.text = "Out in the mist you can still change your Bookmark and Active Songs. Sit by a warm fireplace to connect your full plan."
		_footer_whisper_label.text = "World stays live · Walking slowed to a stroll"

	var clue_matches: bool = LINKABLE_CLUE_IDS.has(WorldState.bookmarked_clue_id)
	var tool_matches: bool = is_tool_equipped
	var song_matches: bool = (WorldState.active_song_id == UNBINDING_MOTIF_ID) or WorldState.is_song_pinned(UNBINDING_MOTIF_ID)
	var linked_song_id: StringName = UNBINDING_MOTIF_ID if song_matches else WorldState.active_song_id
	var now_linked: bool = at_hearth and clue_matches and tool_matches and song_matches

	is_fireside_plan_linked = now_linked
	_marginalia_thread.is_linked = now_linked
	_marginalia_thread.is_hearth = is_hearth_palette
	_marginalia_thread.queue_redraw()

	_connected_note_panel.visible = now_linked
	if now_linked:
		var connected_prose: String = _resolve_connected_note_prose()
		_connected_note_label.text = "Connected Note: %s" % connected_prose
		var recipe_id: StringName = _tool_recipe.recipe_id if _tool_recipe != null and _tool_recipe.recipe_id != &"" else DEFAULT_RECIPE_ID
		var plan_key: String = "%s|%s|%s" % [
			String(WorldState.bookmarked_clue_id),
			String(recipe_id),
			String(linked_song_id),
		]
		if plan_key != _last_emitted_plan_key:
			_last_emitted_plan_key = plan_key
			EventBus.fireside_plan_linked.emit(
				WorldState.bookmarked_clue_id,
				recipe_id,
				linked_song_id
			)
	else:
		_last_emitted_plan_key = ""

	_apply_palette()


func get_bookmark_button_text() -> String:
	return _bookmark_button.text if _bookmark_button != null else ""


func get_belt_button_text() -> String:
	return _belt_button.text if _belt_button != null else ""


func get_song_button_text(motif_id: StringName) -> String:
	if not _song_rows.has(motif_id):
		return ""
	return _song_rows[motif_id].action_button.text


func get_active_songs_counter_text() -> String:
	return _songs_counter_label.text if _songs_counter_label != null else ""


func get_connected_note_text() -> String:
	return _connected_note_label.text if _connected_note_label != null else ""


func is_connected_note_visible() -> bool:
	return _connected_note_panel != null and _connected_note_panel.visible


func get_plan_guidance_text() -> String:
	return _plan_explain_label.text if _plan_explain_label != null else ""


func get_observation_tab_ids() -> Array[StringName]:
	var ids: Array[StringName] = []
	for entry: FolioEntry in _entries:
		if entry != null and entry.entry_id != &"":
			ids.append(entry.entry_id)
	return ids


func get_displayed_texts() -> Array[String]:
	var texts: Array[String] = []
	var labels: Array[Label] = [
		_left_kicker_label,
		_right_kicker_label,
		_obs_title_label,
		_obs_prose_label,
		_obs_scribble_label,
		_obs_margin_label,
		_tool_title_label,
		_tool_summary_label,
		_songs_kicker_label,
		_songs_counter_label,
		_legend_label,
		_plan_header_label,
		_plan_explain_label,
		_slot_clue_value,
		_slot_tool_value,
		_slot_song_value,
		_connected_note_label,
		_footer_whisper_label,
	]
	for lbl: Label in labels:
		if lbl != null and not lbl.text.is_empty():
			texts.append(lbl.text)
	if _bookmark_button != null:
		texts.append(_bookmark_button.text)
	if _belt_button != null:
		texts.append(_belt_button.text)
	for entry_id: StringName in _obs_tab_buttons.keys():
		texts.append(_obs_tab_buttons[entry_id].text)
	for motif_id: StringName in _song_rows.keys():
		var row: _SongRowWidgets = _song_rows[motif_id]
		texts.append(row.title_label.text)
		texts.append(row.action_button.text)
	return texts


func _get_belt_tool_item_id() -> StringName:
	if _tool_recipe != null and _tool_recipe.output_item_id != &"":
		return _tool_recipe.output_item_id
	return DEFAULT_BELT_TOOL_ID


func _get_belt_tool_display_name() -> String:
	if _tool_recipe != null and not _tool_recipe.display_name.strip_edges().is_empty():
		return _tool_recipe.display_name
	return "Rowan-Ash Waxed Cord"


func _resolve_connected_note_prose() -> String:
	if _entries_by_id.has(&"clue_pulled_under"):
		var pulled: FolioEntry = _entries_by_id[&"clue_pulled_under"]
		if not pulled.linked_marginalia_note.strip_edges().is_empty():
			return pulled.linked_marginalia_note.strip_edges()
	return FALLBACK_CONNECTED_NOTE


func _short_tab_label(entry: FolioEntry) -> String:
	match entry.entry_id:
		&"clue_sheep_line":
			return "Sheep Won't Cross"
		&"clue_star_water":
			return "Stars in the Pond"
		&"clue_backwards_tracks":
			return "Backwards Tracks"
		&"clue_pulled_under":
			return "Pulled Under"
	return entry.title


func _build_ui() -> void:
	if _book_surface != null:
		return

	_backdrop = ColorRect.new()
	_backdrop.name = "DimBackdrop"
	_backdrop.color = Color(0.047, 0.063, 0.078, 0.34)
	_backdrop.mouse_filter = Control.MOUSE_FILTER_STOP
	add_child(_backdrop)

	_book_surface = _BookVellumSurface.new()
	_book_surface.name = "FolioBookSurface"
	_book_surface.size = Vector2(BASE_BOOK_WIDTH, BASE_BOOK_HEIGHT)
	add_child(_book_surface)

	var pages_row: HBoxContainer = HBoxContainer.new()
	pages_row.name = "PagesRow"
	pages_row.set_anchors_preset(Control.PRESET_FULL_RECT)
	pages_row.add_theme_constant_override("separation", 0)
	_book_surface.add_child(pages_row)

	# --- LEFT PAGE: Loch Mór: Observations ---
	var left_margin: MarginContainer = MarginContainer.new()
	left_margin.name = "LeftPageMargin"
	left_margin.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	left_margin.size_flags_vertical = Control.SIZE_EXPAND_FILL
	left_margin.add_theme_constant_override("margin_left", 32)
	left_margin.add_theme_constant_override("margin_right", 38)
	left_margin.add_theme_constant_override("margin_top", 22)
	left_margin.add_theme_constant_override("margin_bottom", 20)
	pages_row.add_child(left_margin)

	var left_vbox: VBoxContainer = VBoxContainer.new()
	left_vbox.name = "LeftPageVBox"
	left_vbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	left_vbox.size_flags_vertical = Control.SIZE_EXPAND_FILL
	left_vbox.add_theme_constant_override("separation", 10)
	left_margin.add_child(left_vbox)

	_left_kicker_label = Label.new()
	_left_kicker_label.text = "LOCH MÓR: OBSERVATIONS   ·   PAGE IV"
	_left_kicker_label.add_theme_font_size_override("font_size", 11)
	left_vbox.add_child(_left_kicker_label)

	_obs_tabs_box = HFlowContainer.new()
	_obs_tabs_box.name = "ObservationTabs"
	_obs_tabs_box.add_theme_constant_override("h_separation", 6)
	_obs_tabs_box.add_theme_constant_override("v_separation", 6)
	left_vbox.add_child(_obs_tabs_box)

	_sketch_canvas = _CharcoalSketchCanvas.new()
	_sketch_canvas.name = "CharcoalSketchFrame"
	_sketch_canvas.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	left_vbox.add_child(_sketch_canvas)

	_obs_title_label = Label.new()
	_obs_title_label.name = "ObservationTitle"
	_obs_title_label.add_theme_font_size_override("font_size", 20)
	left_vbox.add_child(_obs_title_label)

	_obs_prose_label = Label.new()
	_obs_prose_label.name = "ObservationProse"
	_obs_prose_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_obs_prose_label.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_obs_prose_label.add_theme_font_size_override("font_size", 14)
	left_vbox.add_child(_obs_prose_label)

	_obs_scribble_label = Label.new()
	_obs_scribble_label.name = "ObservationScribble"
	_obs_scribble_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_obs_scribble_label.add_theme_font_size_override("font_size", 14)
	left_vbox.add_child(_obs_scribble_label)

	var left_actions: HBoxContainer = HBoxContainer.new()
	left_actions.name = "LeftPageActions"
	left_actions.add_theme_constant_override("separation", 10)
	left_vbox.add_child(left_actions)

	_bookmark_button = Button.new()
	_bookmark_button.name = "BookmarkNoteButton"
	_bookmark_button.text = VERB_BOOKMARK_IDLE
	_bookmark_button.custom_minimum_size = Vector2(132.0, 32.0)
	var _e_bm: int = _bookmark_button.pressed.connect(press_bookmark_note)
	left_actions.add_child(_bookmark_button)

	_obs_margin_label = Label.new()
	_obs_margin_label.name = "ObservationMarginNote"
	_obs_margin_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_obs_margin_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_obs_margin_label.add_theme_font_size_override("font_size", 11)
	left_actions.add_child(_obs_margin_label)

	# --- RIGHT PAGE: Belt Tool, Remembered Songs & Fireside Plan ---
	var right_margin: MarginContainer = MarginContainer.new()
	right_margin.name = "RightPageMargin"
	right_margin.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right_margin.size_flags_vertical = Control.SIZE_EXPAND_FILL
	right_margin.add_theme_constant_override("margin_left", 38)
	right_margin.add_theme_constant_override("margin_right", 32)
	right_margin.add_theme_constant_override("margin_top", 22)
	right_margin.add_theme_constant_override("margin_bottom", 20)
	pages_row.add_child(right_margin)

	var right_vbox: VBoxContainer = VBoxContainer.new()
	right_vbox.name = "RightPageVBox"
	right_vbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right_vbox.size_flags_vertical = Control.SIZE_EXPAND_FILL
	right_vbox.add_theme_constant_override("separation", 8)
	right_margin.add_child(right_vbox)

	_right_kicker_label = Label.new()
	_right_kicker_label.text = "BELT TOOL & SONGS   ·   PAGE V"
	_right_kicker_label.add_theme_font_size_override("font_size", 11)
	right_vbox.add_child(_right_kicker_label)

	# Crafted Tool Card
	_craft_card_panel = PanelContainer.new()
	_craft_card_panel.name = "CraftedToolCard"
	right_vbox.add_child(_craft_card_panel)

	var craft_pad: MarginContainer = MarginContainer.new()
	craft_pad.add_theme_constant_override("margin_left", 10)
	craft_pad.add_theme_constant_override("margin_right", 10)
	craft_pad.add_theme_constant_override("margin_top", 8)
	craft_pad.add_theme_constant_override("margin_bottom", 8)
	_craft_card_panel.add_child(craft_pad)

	var craft_row: HBoxContainer = HBoxContainer.new()
	craft_row.add_theme_constant_override("separation", 10)
	craft_pad.add_child(craft_row)

	_tool_sketch = _ToolSketchIcon.new()
	craft_row.add_child(_tool_sketch)

	var craft_info: VBoxContainer = VBoxContainer.new()
	craft_info.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	craft_info.add_theme_constant_override("separation", 4)
	craft_row.add_child(craft_info)

	var craft_top: HBoxContainer = HBoxContainer.new()
	craft_info.add_child(craft_top)

	_tool_title_label = Label.new()
	_tool_title_label.text = "Rowan-Ash Waxed Cord"
	_tool_title_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_tool_title_label.add_theme_font_size_override("font_size", 14)
	craft_top.add_child(_tool_title_label)

	_belt_button = Button.new()
	_belt_button.name = "CarryOnBeltButton"
	_belt_button.text = VERB_BELT_IDLE
	_belt_button.custom_minimum_size = Vector2(118.0, 26.0)
	var _e_belt: int = _belt_button.pressed.connect(press_carry_on_belt)
	craft_top.add_child(_belt_button)

	_tool_summary_label = Label.new()
	_tool_summary_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_tool_summary_label.add_theme_font_size_override("font_size", 11)
	_tool_summary_label.text = "Rub crushed rowan bark, bog salt, and warm tallow onto a braided hemp rope. When the water-horse comes close, use this rope to break its disguise."
	craft_info.add_child(_tool_summary_label)

	# Remembered Songs section header + Active Songs (N / 4) counter + legend + stack
	var songs_header_row: HBoxContainer = HBoxContainer.new()
	songs_header_row.name = "RememberedSongsHeaderRow"
	right_vbox.add_child(songs_header_row)

	_songs_kicker_label = Label.new()
	_songs_kicker_label.text = "REMEMBERED SONGS"
	_songs_kicker_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_songs_kicker_label.add_theme_font_size_override("font_size", 11)
	songs_header_row.add_child(_songs_kicker_label)

	_songs_counter_label = Label.new()
	_songs_counter_label.name = "ActiveSongsCounterLabel"
	_songs_counter_label.text = "Active Songs (0 / %d)" % WorldState.MAX_PINNED_SONGS
	_songs_counter_label.add_theme_font_size_override("font_size", 11)
	songs_header_row.add_child(_songs_counter_label)

	_legend_label = Label.new()
	_legend_label.text = "Dark Tip = Direction · Dot = Quick Tap · Wavy Tail = Hold to Ring"
	_legend_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_legend_label.add_theme_font_size_override("font_size", 10)
	right_vbox.add_child(_legend_label)

	_motif_stack_box = VBoxContainer.new()
	_motif_stack_box.name = "RememberedSongsStack"
	_motif_stack_box.add_theme_constant_override("separation", 6)
	right_vbox.add_child(_motif_stack_box)

	# Fireside Plan panel
	_plan_panel = PanelContainer.new()
	_plan_panel.name = "FiresidePlanPanel"
	_plan_panel.size_flags_vertical = Control.SIZE_EXPAND_FILL
	right_vbox.add_child(_plan_panel)

	var plan_overlay_host: Control = Control.new()
	plan_overlay_host.name = "FiresidePlanOverlayHost"
	plan_overlay_host.set_anchors_preset(Control.PRESET_FULL_RECT)
	plan_overlay_host.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_plan_panel.add_child(plan_overlay_host)

	_marginalia_thread = _MarginaliaThreadOverlay.new()
	_marginalia_thread.name = "MarginaliaThreadVisual"
	plan_overlay_host.add_child(_marginalia_thread)

	var plan_pad: MarginContainer = MarginContainer.new()
	plan_pad.add_theme_constant_override("margin_left", 11)
	plan_pad.add_theme_constant_override("margin_right", 11)
	plan_pad.add_theme_constant_override("margin_top", 8)
	plan_pad.add_theme_constant_override("margin_bottom", 8)
	_plan_panel.add_child(plan_pad)

	var plan_vbox: VBoxContainer = VBoxContainer.new()
	plan_vbox.add_theme_constant_override("separation", 5)
	plan_pad.add_child(plan_vbox)

	_plan_header_label = Label.new()
	_plan_header_label.text = "FIRESIDE PLAN"
	_plan_header_label.add_theme_font_size_override("font_size", 11)
	plan_vbox.add_child(_plan_header_label)

	_plan_explain_label = Label.new()
	_plan_explain_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_plan_explain_label.add_theme_font_size_override("font_size", 11)
	plan_vbox.add_child(_plan_explain_label)

	var slots_row: HBoxContainer = HBoxContainer.new()
	slots_row.name = "FiresidePlanSlots"
	slots_row.add_theme_constant_override("separation", 8)
	plan_vbox.add_child(slots_row)

	_slot_clue_value = _create_plan_slot(slots_row, "BOOKMARKED CLUE")
	_slot_tool_value = _create_plan_slot(slots_row, "TOOL ON BELT")
	_slot_song_value = _create_plan_slot(slots_row, "ACTIVE SONG")

	_connected_note_panel = PanelContainer.new()
	_connected_note_panel.name = "ConnectedNotePanel"
	_connected_note_panel.visible = false
	plan_vbox.add_child(_connected_note_panel)

	var note_pad: MarginContainer = MarginContainer.new()
	note_pad.add_theme_constant_override("margin_left", 9)
	note_pad.add_theme_constant_override("margin_right", 9)
	note_pad.add_theme_constant_override("margin_top", 5)
	note_pad.add_theme_constant_override("margin_bottom", 5)
	_connected_note_panel.add_child(note_pad)

	_connected_note_label = Label.new()
	_connected_note_label.name = "ConnectedNoteLabel"
	_connected_note_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_connected_note_label.add_theme_font_size_override("font_size", 11)
	note_pad.add_child(_connected_note_label)

	# Ambient footer whisper
	_footer_whisper_label = Label.new()
	_footer_whisper_label.name = "AmbientFooterWhisper"
	_footer_whisper_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	_footer_whisper_label.add_theme_font_size_override("font_size", 12)
	_footer_whisper_label.add_theme_color_override("font_color", Color(0.925, 0.910, 0.878, 0.78))
	_footer_whisper_label.text = "World stays live · Walking slowed to a stroll"
	add_child(_footer_whisper_label)


func _create_plan_slot(parent: HBoxContainer, kicker_text: String) -> Label:
	var panel: PanelContainer = PanelContainer.new()
	panel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var style: StyleBoxFlat = StyleBoxFlat.new()
	style.bg_color = Color(1.0, 0.98, 0.94, 0.28)
	style.border_color = MIST_INK_FAINT
	style.border_width_left = 1
	style.border_width_top = 1
	style.border_width_right = 1
	style.border_width_bottom = 1
	style.corner_radius_top_left = 3
	style.corner_radius_top_right = 3
	style.corner_radius_bottom_right = 3
	style.corner_radius_bottom_left = 3
	panel.add_theme_stylebox_override("panel", style)
	parent.add_child(panel)

	var margin: MarginContainer = MarginContainer.new()
	margin.add_theme_constant_override("margin_left", 7)
	margin.add_theme_constant_override("margin_right", 7)
	margin.add_theme_constant_override("margin_top", 5)
	margin.add_theme_constant_override("margin_bottom", 5)
	panel.add_child(margin)

	var vbox: VBoxContainer = VBoxContainer.new()
	vbox.add_theme_constant_override("separation", 2)
	margin.add_child(vbox)

	var kicker: Label = Label.new()
	kicker.text = kicker_text
	kicker.add_theme_font_size_override("font_size", 9)
	kicker.add_theme_color_override("font_color", MIST_INK_SECONDARY)
	vbox.add_child(kicker)

	var value_lbl: Label = Label.new()
	value_lbl.text = "None chosen"
	value_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	value_lbl.add_theme_font_size_override("font_size", 11)
	value_lbl.add_theme_color_override("font_color", MIST_INK_PRIMARY)
	vbox.add_child(value_lbl)
	return value_lbl


func _rebuild_observation_tabs() -> void:
	for child: Node in _obs_tabs_box.get_children():
		child.queue_free()
	_obs_tab_buttons.clear()

	for entry: FolioEntry in _entries:
		if entry == null or entry.entry_id == &"":
			continue
		var btn: Button = Button.new()
		btn.name = "Tab_%s" % String(entry.entry_id)
		btn.toggle_mode = true
		btn.text = _short_tab_label(entry)
		btn.add_theme_font_size_override("font_size", 11)
		var _e_tab: int = btn.pressed.connect(select_observation.bind(entry.entry_id))
		_obs_tabs_box.add_child(btn)
		_obs_tab_buttons[entry.entry_id] = btn


func _rebuild_song_cards() -> void:
	for child: Node in _motif_stack_box.get_children():
		child.queue_free()
	_song_rows.clear()

	for motif: MotifDefinition in _motifs:
		if motif == null or motif.motif_id == &"":
			continue
		var card: PanelContainer = PanelContainer.new()
		card.name = "SongCard_%s" % String(motif.motif_id)
		_motif_stack_box.add_child(card)

		var pad: MarginContainer = MarginContainer.new()
		pad.add_theme_constant_override("margin_left", 9)
		pad.add_theme_constant_override("margin_right", 9)
		pad.add_theme_constant_override("margin_top", 5)
		pad.add_theme_constant_override("margin_bottom", 5)
		card.add_child(pad)

		var vbox: VBoxContainer = VBoxContainer.new()
		vbox.add_theme_constant_override("separation", 3)
		pad.add_child(vbox)

		var top_row: HBoxContainer = HBoxContainer.new()
		vbox.add_child(top_row)

		var title_lbl: Label = Label.new()
		title_lbl.text = motif.display_title
		title_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		title_lbl.add_theme_font_size_override("font_size", 13)
		top_row.add_child(title_lbl)

		var action_btn: Button = Button.new()
		action_btn.name = "SongBtn_%s" % String(motif.motif_id)
		action_btn.text = VERB_SONG_IDLE
		action_btn.custom_minimum_size = Vector2(146.0, 24.0)
		var _e_song: int = action_btn.pressed.connect(press_toggle_active_song.bind(motif.motif_id))
		top_row.add_child(action_btn)

		var renderer: CompassDiamondRenderer = CompassDiamondRenderer.new()
		renderer.name = "SongDiamonds_%s" % String(motif.motif_id)
		renderer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		renderer.set_motif(motif, false)
		vbox.add_child(renderer)

		var row: _SongRowWidgets = _SongRowWidgets.new()
		row.motif_id = motif.motif_id
		row.card_panel = card
		row.title_label = title_lbl
		row.action_button = action_btn
		row.renderer = renderer
		_song_rows[motif.motif_id] = row


func _update_tool_card_content() -> void:
	if _tool_title_label != null:
		_tool_title_label.text = _get_belt_tool_display_name()
	if _tool_summary_label != null:
		if _tool_recipe != null and not _tool_recipe.guidebook_summary.strip_edges().is_empty():
			_tool_summary_label.text = _tool_recipe.guidebook_summary.strip_edges()


func _apply_palette() -> void:
	var ink_primary: Color = HEARTH_INK_PRIMARY if is_hearth_palette else MIST_INK_PRIMARY
	var ink_secondary: Color = HEARTH_INK_SECONDARY if is_hearth_palette else MIST_INK_SECONDARY
	var ink_faint: Color = HEARTH_INK_FAINT if is_hearth_palette else MIST_INK_FAINT
	var ink_accent: Color = HEARTH_INK_ACCENT if is_hearth_palette else MIST_INK_ACCENT
	var thread_col: Color = HEARTH_THREAD if is_hearth_palette else MIST_THREAD

	if _book_surface != null:
		_book_surface.is_hearth = is_hearth_palette
		_book_surface.queue_redraw()
	if _tool_sketch != null:
		_tool_sketch.is_hearth = is_hearth_palette
		_tool_sketch.queue_redraw()
	if _sketch_canvas != null:
		_sketch_canvas.is_hearth = is_hearth_palette
		_sketch_canvas.queue_redraw()

	_set_label_color(_left_kicker_label, ink_secondary)
	_set_label_color(_right_kicker_label, ink_secondary)
	_set_label_color(_obs_title_label, ink_primary)
	_set_label_color(_obs_prose_label, ink_primary)
	_set_label_color(_obs_scribble_label, ink_accent)
	_set_label_color(_obs_margin_label, ink_secondary)
	_set_label_color(_tool_title_label, ink_primary)
	_set_label_color(_tool_summary_label, ink_primary)
	_set_label_color(_songs_kicker_label, ink_secondary)
	_set_label_color(_songs_counter_label, ink_accent)
	_set_label_color(_legend_label, ink_secondary)
	_set_label_color(_plan_header_label, ink_secondary)
	_set_label_color(_plan_explain_label, ink_secondary)
	_set_label_color(_slot_clue_value, ink_primary)
	_set_label_color(_slot_tool_value, ink_primary)
	_set_label_color(_slot_song_value, ink_primary)
	_set_label_color(_connected_note_label, ink_primary)

	var is_tool_equipped: bool = WorldState.equipped_belt_item_id == _get_belt_tool_item_id()
	if _craft_card_panel != null:
		var craft_style: StyleBoxFlat = _make_card_style(is_tool_equipped, ink_faint, thread_col)
		_craft_card_panel.add_theme_stylebox_override("panel", craft_style)

	for motif_id: StringName in _song_rows.keys():
		var row: _SongRowWidgets = _song_rows[motif_id]
		var is_active: bool = WorldState.is_song_pinned(motif_id) or WorldState.active_song_id == motif_id
		row.card_panel.add_theme_stylebox_override("panel", _make_card_style(is_active, ink_faint, thread_col))
		_set_label_color(row.title_label, ink_primary)

	if _plan_panel != null:
		var plan_style: StyleBoxFlat = StyleBoxFlat.new()
		plan_style.bg_color = Color(0.518, 0.290, 0.133, 0.08) if is_hearth_palette else Color(0.176, 0.204, 0.227, 0.06)
		plan_style.border_color = thread_col if is_fireside_plan_linked else ink_faint
		plan_style.border_width_left = 1
		plan_style.border_width_top = 1
		plan_style.border_width_right = 1
		plan_style.border_width_bottom = 1
		plan_style.corner_radius_top_left = 4
		plan_style.corner_radius_top_right = 4
		plan_style.corner_radius_bottom_right = 4
		plan_style.corner_radius_bottom_left = 4
		_plan_panel.add_theme_stylebox_override("panel", plan_style)

	if _connected_note_panel != null:
		var note_style: StyleBoxFlat = StyleBoxFlat.new()
		note_style.bg_color = Color(0.635, 0.306, 0.125, 0.12)
		note_style.border_color = thread_col
		note_style.border_width_left = 3
		note_style.border_width_top = 0
		note_style.border_width_right = 0
		note_style.border_width_bottom = 0
		_connected_note_panel.add_theme_stylebox_override("panel", note_style)


func _make_card_style(highlighted: bool, ink_faint: Color, thread_col: Color) -> StyleBoxFlat:
	var style: StyleBoxFlat = StyleBoxFlat.new()
	style.bg_color = Color(0.604, 0.282, 0.133, 0.10) if highlighted else Color(0.165, 0.133, 0.102, 0.04)
	style.border_color = thread_col if highlighted else ink_faint
	style.border_width_left = 1
	style.border_width_top = 1
	style.border_width_right = 1
	style.border_width_bottom = 1
	style.corner_radius_top_left = 4
	style.corner_radius_top_right = 4
	style.corner_radius_bottom_right = 4
	style.corner_radius_bottom_left = 4
	return style


func _set_label_color(lbl: Label, col: Color) -> void:
	if lbl != null:
		lbl.add_theme_color_override("font_color", col)
