## Binder tab 2, Cards & Slots, redesigned with Golden Ratio (φ = 1.618) proportions,
## plain-English 8+ labels, and 1-click equipping on the 1600 x 900 sheet:
##   left (38.2% = 580 px)   ① Pick a Diamond (always-visible Cross at 2.0x)
##                           ② Pick a Layer (Main Power / Border (Bonus) / Helper Boost)
##                           + ? Field Guide button
##   right (61.8% = 916 px)  ③ Click a Card to Equip (1-line live preview + 3x2 grid)
## Every change goes to the host at once with a sparkle and chime.
class_name BinderCardBench
extends Control

## Golden Ratio 2-zone split across 1520 px usable width: 580 px (38.2%) : 916 px (61.8%).
const LEFT: Rect2 = Rect2(40.0, 208.0, 580.0, 610.0)
const RIGHT: Rect2 = Rect2(644.0, 208.0, 916.0, 610.0)
const GRID_COLUMNS: int = 3
const GRID_ROWS: int = 2
const MINI_CARD: Vector2 = Vector2(168.0, 198.0)
const SPOTLIGHT_CARD: Vector2 = Vector2(220.0, 308.0)
const LAYER_NAMES: Array[String] = ["2 · Border (Bonus)", "1 · Main Power", "3 · Helper Boost"]
const FILTERS: Array[int] = [GrimoireBinderPanel.Layer.CARD, GrimoireBinderPanel.Layer.TUCK, GrimoireBinderPanel.Layer.PLACE]

var binder: GrimoireBinderPanel
var _left_col: VBoxContainer
var _cross_box: VBoxContainer
var _pair_text: Label
var _layers_col: VBoxContainer
var _right: VBoxContainer
## Kept for celebration flight origin on 1-click or keyboard accept.
var spotlight: InkCardFace


func build(owner: GrimoireBinderPanel) -> void:
	binder = owner
	name = "CardBench"
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	size = GrimoireBinderPanel.SHEET_SIZE

	var left_panel: PanelContainer = BinderKit.panel(AtelierTheme.page_style())
	BinderKit.place(self, left_panel, LEFT.position, LEFT.size.x, LEFT.size.y)
	_left_col = BinderKit.column(8)
	left_panel.add_child(_left_col)

	var cross_header: HBoxContainer = BinderKit.line(8)
	cross_header.add_child(BinderKit.kicker("① Pick a Diamond", AtelierTheme.GOLD))
	var well_lbl: Label = BinderKit.text("", AtelierTheme.SMALL_SIZE + 1, AtelierTheme.INK_DROP)
	well_lbl.name = "WellLabel"
	well_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	well_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	cross_header.add_child(well_lbl)
	_left_col.add_child(cross_header)

	_cross_box = BinderKit.column(4)
	_cross_box.alignment = BoxContainer.ALIGNMENT_CENTER
	_left_col.add_child(_cross_box)
	var holder: CenterContainer = CenterContainer.new()
	holder.mouse_filter = Control.MOUSE_FILTER_IGNORE
	holder.custom_minimum_size = Vector2(LEFT.size.x - 28.0, 310.0)
	_cross_box.add_child(holder)
	holder.add_child(binder.widget)
	_pair_text = BinderKit.text("", AtelierTheme.SMALL_SIZE + 1, AtelierTheme.INK, LEFT.size.x - 36.0)
	_pair_text.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_cross_box.add_child(_pair_text)

	_layers_col = BinderKit.column(6)
	_left_col.add_child(_layers_col)

	var right_panel: PanelContainer = BinderKit.panel(AtelierTheme.page_style())
	BinderKit.place(self, right_panel, RIGHT.position, RIGHT.size.x, RIGHT.size.y)
	_right = BinderKit.column(8)
	right_panel.add_child(_right)


func refresh() -> void:
	if not is_instance_valid(binder) or not is_instance_valid(binder.actor):
		return
	var well_lbl: Label = _left_col.find_child("WellLabel", true, false) as Label
	if well_lbl != null:
		var level: int = PartyProgress.current.character_level(binder.actor.loadout.class_id)
		well_lbl.text = "Open Slots: %d / 7  ·  Ink Energy: %d" % [GrimoireRules.slots_open(level), binder.well_depth()]
	var synergy: Dictionary = binder.widget.socket_view(binder.selected_socket())["synergy"]
	_pair_text.text = GrimoireBinderPanel._diorama_text(synergy)
	_pair_text.add_theme_color_override(&"font_color", AtelierTheme.GOLD if synergy["is_home_ground_harmony"] else AtelierTheme.INK_MUTED)
	spotlight = null
	_fill_layers()
	_fill_collection()


# --- Left Zone (38.2%): Always-visible Diamond Layers -------------------------------------------

func _fill_layers() -> void:
	BinderKit.clear(_layers_col)
	var level: int = PartyProgress.current.character_level(binder.actor.loadout.class_id)
	var socket: int = binder.selected_socket()
	var step_bar: HBoxContainer = BinderKit.line(8)
	step_bar.add_child(BinderKit.kicker("② Pick a Layer (%s)" % GrimoireRules.SOCKET_NAMES[socket], AtelierTheme.GOLD))
	var cost_lbl: Label = BinderKit.text(binder.socket_cost_line(socket), AtelierTheme.SMALL_SIZE, AtelierTheme.INK_MUTED)
	cost_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	cost_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	step_bar.add_child(cost_lbl)
	_layers_col.add_child(step_bar)

	if not GrimoireRules.socket_open(socket, level):
		var shut: PanelContainer = BinderKit.row_box(false, true, 8.0)
		shut.add_child(BinderKit.text("▢ %s (You are Lv %d)" % [GrimoireRules.socket_opens_text(socket), level],
			AtelierTheme.BODY_SIZE, AtelierTheme.INK_DIM, LEFT.size.x - 44.0))
		_layers_col.add_child(shut)
	else:
		# Show Main Power first (Pareto 80/20: most important layer on top), then Border, then Helper Boost.
		for layer: int in [GrimoireBinderPanel.Layer.CARD, GrimoireBinderPanel.Layer.PLACE, GrimoireBinderPanel.Layer.TUCK]:
			_layers_col.add_child(_layer_row(layer, level))
	_layers_col.add_child(_guide_row())


func _layer_row(layer: int, level: int) -> PanelContainer:
	var chosen: bool = binder.shown_layer() == layer and binder.bench_layer != GrimoireBinderPanel.GUIDE_ROW
	var tuck_locked: bool = layer == GrimoireBinderPanel.Layer.TUCK and not GrimoireRules.tuck_open(level) and not GrimoireRules.all_open()
	if tuck_locked:
		var locked_box: PanelContainer = BinderKit.row_box(false, true, 6.0)
		var locked_line: HBoxContainer = BinderKit.line(8)
		locked_box.add_child(locked_line)
		locked_line.add_child(BinderKit.kicker(LAYER_NAMES[layer], AtelierTheme.INK_DIM))
		var when_lbl: Label = BinderKit.text("Opens at Lv %d" % GrimoireRules.TUCK_OPEN_LEVEL, AtelierTheme.SMALL_SIZE, AtelierTheme.INK_DIM)
		when_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		when_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		locked_line.add_child(when_lbl)
		return locked_box

	var box: PanelContainer = BinderKit.row_box(chosen, false, 7.0)
	BinderKit.on_click(box, binder.open_layer.bind(layer))
	var stack: VBoxContainer = BinderKit.column(2)
	box.add_child(stack)
	var top: HBoxContainer = BinderKit.line(8)
	var kicker: Label = BinderKit.kicker(LAYER_NAMES[layer], AtelierTheme.GOLD if chosen else AtelierTheme.GILT)
	kicker.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	top.add_child(kicker)
	var held: StringName = binder.layer_copy(layer)
	var card: ScribeCardResource = ArsenalCatalog.current.card(ScribeCardResource.copy_card_id(held)) if held != &"" else null
	var badge: String = "Browsing" if chosen else "Change"
	top.add_child(BinderKit.chip(badge, AtelierTheme.GOLD if chosen else AtelierTheme.LINE_DIM))
	stack.add_child(top)
	var title: HBoxContainer = BinderKit.line(8)
	title.add_child(BinderKit.text(card.display_name if card != null else binder.empty_layer_text(layer), AtelierTheme.BODY_SIZE,
		AtelierTheme.INK if card != null else AtelierTheme.INK_DIM))
	if card != null:
		title.add_child(BinderKit.sign_chip(card.scribe_sign))
	stack.add_child(title)
	return box


func _guide_row() -> PanelContainer:
	var chosen: bool = binder.bench_layer == GrimoireBinderPanel.GUIDE_ROW
	var box: PanelContainer = BinderKit.row_box(chosen, false, 6.0)
	BinderKit.on_click(box, binder.show_guide)
	var row: HBoxContainer = BinderKit.line(10)
	box.add_child(row)
	row.add_child(BinderKit.chip("?", AtelierTheme.GOLD))
	row.add_child(BinderKit.text("Field Guide · How Cards, Slots & Seals Work", AtelierTheme.BODY_SIZE, AtelierTheme.GOLD if chosen else AtelierTheme.INK))
	return box


# --- Right Zone (61.8%): ③ Click a Card to Equip ------------------------------------------------

func _fill_collection() -> void:
	BinderKit.clear(_right)
	var layer: int = binder.shown_layer()
	var top_bar: HBoxContainer = BinderKit.line(10)
	top_bar.add_child(BinderKit.kicker("③ Click a Card to Equip", AtelierTheme.GOLD))
	var filters: HBoxContainer = BinderKit.line(6)
	filters.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	filters.alignment = BoxContainer.ALIGNMENT_END
	for shown: int in FILTERS:
		var on: bool = layer == shown
		var tab: PanelContainer = BinderKit.panel(AtelierTheme.tab_style(on))
		tab.add_child(BinderKit.text(binder.filter_name(shown), AtelierTheme.SMALL_SIZE + 1, AtelierTheme.INK if on else AtelierTheme.INK_MUTED))
		BinderKit.on_click(tab, binder.open_layer.bind(shown))
		filters.add_child(tab)
	top_bar.add_child(filters)
	_right.add_child(top_bar)

	var options: Array[StringName] = binder.layer_options(layer)
	var cursor: int = clampi(binder.layer_row(layer), 0, maxi(0, options.size() - 1))
	var highlighted_key: StringName = options[cursor] if not options.is_empty() else &""
	var verdict: Array = binder.fit_verdict(layer, highlighted_key)
	var fits: bool = bool(verdict[1])
	var preview_bar: PanelContainer = BinderKit.row_box(fits, not fits, 7.0)
	var preview_card: ScribeCardResource = ArsenalCatalog.current.card(ScribeCardResource.copy_card_id(highlighted_key)) if highlighted_key != &"" else null
	var preview_text: String = binder.spotlight_words(layer, highlighted_key, verdict)
	if preview_card != null and preview_card.kid_text != "":
		preview_text = "%s — %s  (%s)" % [preview_card.display_name, preview_card.kid_text, preview_text]
	preview_bar.add_child(BinderKit.text(preview_text, AtelierTheme.SMALL_SIZE + 1,
		AtelierTheme.GOLD if fits else AtelierTheme.BAD, RIGHT.size.x - 52.0))
	BinderKit.on_click(preview_bar, binder.accept)
	_right.add_child(preview_bar)

	var browsing: bool = binder.column != GrimoireBinderPanel.Column.DIAMONDS
	var last_row: int = maxi(0, (options.size() - 1) / GRID_COLUMNS)
	var first_row: int = clampi(cursor / GRID_COLUMNS - (GRID_ROWS - 1), 0, maxi(0, last_row - (GRID_ROWS - 1)))
	var first: int = first_row * GRID_COLUMNS
	if first > 0:
		_right.add_child(BinderKit.text("↑ more cards", AtelierTheme.SMALL_SIZE, AtelierTheme.INK_DIM))
	var grid: GridContainer = GridContainer.new()
	grid.columns = GRID_COLUMNS
	grid.add_theme_constant_override(&"h_separation", 24)
	grid.add_theme_constant_override(&"v_separation", 10)
	grid.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_right.add_child(grid)
	for index: int in range(first, mini(options.size(), first + GRID_COLUMNS * GRID_ROWS)):
		grid.add_child(_mini_card(layer, options[index], index, browsing and index == cursor))
	if options.size() > first + GRID_COLUMNS * GRID_ROWS:
		_right.add_child(BinderKit.text("↓ more cards", AtelierTheme.SMALL_SIZE, AtelierTheme.INK_DIM))


## One card in the grid: 1-click to equip immediately, with clear status badge.
func _mini_card(layer: int, copy_key: StringName, index: int, chosen: bool) -> Control:
	var verdict: Array = binder.fit_verdict(layer, copy_key)
	var fits: bool = bool(verdict[1])
	var stack: VBoxContainer = BinderKit.column(3)
	var face: InkCardFace = InkCardFace.new(copy_key, true)
	face.custom_minimum_size = MINI_CARD
	face.chosen = chosen
	face.shut = not fits
	BinderKit.on_click(face, binder.pick_layer_row.bind(layer, index))
	if chosen:
		spotlight = face
	stack.add_child(face)
	var said: String = String(verdict[0])
	var badge_text: String = said
	var colour: Color = AtelierTheme.GOOD if fits else AtelierTheme.BAD
	if said == "in use" or said == "tucked":
		badge_text = "✓ EQUIPPED"
		colour = AtelierTheme.GOLD
	elif fits:
		badge_text = "CLICK TO EQUIP"
	var ribbon: Label = BinderKit.text(badge_text, AtelierTheme.SMALL_SIZE - 1, colour)
	ribbon.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	ribbon.custom_minimum_size = Vector2(MINI_CARD.x, 0.0)
	ribbon.clip_text = true
	stack.add_child(ribbon)
	return stack
