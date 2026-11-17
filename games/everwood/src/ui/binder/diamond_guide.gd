## The Everwood Field Guide: an illustrated, multi-page manual for ages 8+
## explaining:
##   Page 1 — Cards & Slots (how the Cross Diamonds, Main Power, Border Bonus,
##            Helper Boost, and 1-click equipping work)
##   Page 2 — Hero & Gear Seals (Weapon, Shield & Cloak Seals at a Campfire or Scribe Desk)
##   Page 3 — Using Powers in a Fight (Combos, Gold Flash Flow-Link, & Calming)
## Accessible from the "? Field Guide" button in the Grimoire Binder header,
## the Cards & Slots bench, or the Options -> Gameplay menu.
class_name DiamondGuide
extends Control

signal done

enum Page { CARDS, SEALS, FIGHT }

const SHEET: Vector2 = Vector2(1600.0, 900.0)
const PANEL: Rect2 = Rect2(100.0, 96.0, 1400.0, 720.0)
## Golden Ratio (φ = 1.618) inside the 1400 px panel: 38.2% visual diagram (520 px) / 61.8% steps.
const PICTURE: Rect2 = Rect2(140.0, 210.0, 520.0, 500.0)
const PAGE_TITLES: Array[String] = [
	"1. Cards & Slots (How to Equip)",
	"2. Hero & Gear Seals",
	"3. Using Powers in a Fight",
]
const PAGE_STEPS: Array[Array] = [
	[
		"Your Cross has 3 Diamond buttons: L (Guard), R (Skill), and L+R (Big Move).",
		"Main Power (center): what the button does — an attack, shield, or heal.",
		"Border Bonus (frame): adds a bonus! Match its color to the Main Power for a Gold Star.",
		"Helper Boost (underneath): opens at Lv 10 to power up the card above it.",
		"Purple Dots = Ink Energy cost. Refill Ink by calming foes or resting at a fire.",
		"To equip: ① Click a Diamond, ② Pick a Layer, ③ Click any Card on the right!",
	],
	[
		"Your hero wears 3 Gear Seals: one on your Weapon, Shield/Off-hand, and Cloak.",
		"Weapon Seal: makes your hits stronger or adds extra stagger.",
		"Shield / Off-hand Seal: blocks elemental attacks and stops stuns.",
		"Cloak / Mantle Seal: helps you move faster and stand steady.",
		"Same card, different job! Moving a Seal from one piece to another takes 1 click.",
		"Visit any Campfire or Scribe Desk to swap Seals. Marks upgrade cards to Gold & Star-Ink!",
	],
	[
		"Three-Beat Combo: press Light → Light → Heavy (J → J → K) for a golden finisher!",
		"Steady walking + Heavy always swings your true Heavy attack (no accidental card).",
		"Gold Flash (Flow-Link): hit a foe, then press E or R during the gold flash to cast fast!",
		"Guard & Dodge: hold Q to raise your 3D shield, or press L to dodge and gain +10 Breath.",
		"Enemy States: watch the target ring! Circle behind BRACED foes, hit STAGGERED foes with Heavy.",
		"Calm Wavering Foes: when ★ CALM NOW! [J] appears, press Light to calm them and refill Ink!",
	],
]
## Where each numbered tag sits on Page 1's exploded Diamond diagram.
const TAGS: Array[Vector2] = [Vector2(260.0, 468.0), Vector2(305.0, 215.0), Vector2(428.0, 140.0), Vector2(146.0, 380.0), Vector2(322.0, 38.0), Vector2(90.0, 96.0)]

var current_page: int = Page.CARDS
var _age: float = 0.0
var _tab_chips: Array[PanelContainer] = []
var _words_col: VBoxContainer
var _picture: Control


func _ready() -> void:
	name = "DiamondGuide"
	size = SHEET
	mouse_filter = Control.MOUSE_FILTER_STOP
	var veil: ColorRect = ColorRect.new()
	veil.color = Color(0.05, 0.035, 0.025, 0.86)
	veil.size = SHEET
	veil.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(veil)
	var page: PanelContainer = BinderKit.panel(AtelierTheme.page_style(true))
	page.position = PANEL.position
	page.custom_minimum_size = PANEL.size
	page.size = PANEL.size
	add_child(page)
	_build_top_tabs()
	_picture = Control.new()
	_picture.name = "Picture"
	_picture.position = PICTURE.position
	_picture.size = PICTURE.size
	_picture.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_picture.draw.connect(_draw_picture.bind(_picture))
	add_child(_picture)
	_words_col = BinderKit.column(14)
	_words_col.position = Vector2(690.0, 198.0)
	_words_col.custom_minimum_size = Vector2(770.0, 0.0)
	add_child(_words_col)
	_refresh_page()


func _build_top_tabs() -> void:
	var bar: HBoxContainer = BinderKit.line(10)
	bar.position = Vector2(PANEL.position.x + 28.0, PANEL.position.y + 22.0)
	add_child(bar)
	bar.add_child(BinderKit.text("FIELD GUIDE", BinderKit.BIG_SIZE, AtelierTheme.GOLD))
	for index: int in PAGE_TITLES.size():
		var chip: PanelContainer = BinderKit.panel(AtelierTheme.tab_style(index == current_page))
		chip.add_child(BinderKit.text(PAGE_TITLES[index], AtelierTheme.BODY_SIZE, AtelierTheme.INK if index == current_page else AtelierTheme.INK_MUTED))
		BinderKit.on_click(chip, set_page.bind(index))
		bar.add_child(chip)
		_tab_chips.append(chip)


func set_page(page_index: int) -> void:
	current_page = wrapi(page_index, 0, PAGE_TITLES.size())
	AudioCues.play(&"menu_move")
	_refresh_page()


func next_page() -> void:
	set_page(current_page + 1)


func prev_page() -> void:
	set_page(current_page - 1)


func _refresh_page() -> void:
	for index: int in _tab_chips.size():
		var on: bool = index == current_page
		_tab_chips[index].add_theme_stylebox_override(&"panel", AtelierTheme.tab_style(on))
		var lbl: Label = _tab_chips[index].get_child(0) as Label
		if lbl != null:
			lbl.add_theme_color_override(&"font_color", AtelierTheme.INK if on else AtelierTheme.INK_MUTED)
	BinderKit.clear(_words_col)
	_words_col.add_child(BinderKit.text(PAGE_TITLES[current_page], BinderKit.BIG_SIZE + 2, AtelierTheme.GOLD))
	var steps: Array = PAGE_STEPS[current_page]
	for index: int in steps.size():
		var row: HBoxContainer = BinderKit.line(12)
		row.add_child(_number(index + 1))
		row.add_child(BinderKit.text(String(steps[index]), AtelierTheme.BODY_SIZE + 2, AtelierTheme.INK, 700.0))
		_words_col.add_child(row)
	var nav: HBoxContainer = BinderKit.line(12)
	var prev_btn: PanelContainer = BinderKit.row_box(false)
	prev_btn.add_child(BinderKit.text("← Prev Page", AtelierTheme.BODY_SIZE + 1, AtelierTheme.INK))
	BinderKit.on_click(prev_btn, prev_page)
	nav.add_child(prev_btn)
	var next_btn: PanelContainer = BinderKit.row_box(false)
	next_btn.add_child(BinderKit.text("Next Page →", AtelierTheme.BODY_SIZE + 1, AtelierTheme.INK))
	BinderKit.on_click(next_btn, next_page)
	nav.add_child(next_btn)
	var go: PanelContainer = BinderKit.row_box(true)
	go.add_child(BinderKit.text("Got it! (Light / Esc)", AtelierTheme.BODY_SIZE + 2, AtelierTheme.GOLD))
	BinderKit.on_click(go, close)
	nav.add_child(go)
	_words_col.add_child(nav)
	if is_instance_valid(_picture):
		_picture.queue_redraw()


func _process(delta: float) -> void:
	_age += delta
	if is_instance_valid(_picture):
		_picture.queue_redraw()


func close() -> void:
	AudioCues.play(&"menu_move")
	done.emit()
	queue_free()


## A gold numbered disc (the steps and the picture's tags share them).
static func _number(value: int) -> PanelContainer:
	var style: StyleBoxFlat = AtelierTheme.chip_style(AtelierTheme.GOLD, AtelierTheme.ROW_CHOSEN)
	style.set_corner_radius_all(16)
	style.content_margin_left = 10.0
	style.content_margin_right = 10.0
	var disc: PanelContainer = BinderKit.panel(style)
	disc.add_child(BinderKit.text(str(value), AtelierTheme.BODY_SIZE + 2, AtelierTheme.GOLD))
	return disc


func _draw_picture(on: Control) -> void:
	match current_page:
		Page.SEALS:
			_draw_seals_diagram(on)
		Page.FIGHT:
			_draw_fight_diagram(on)
		_:
			_draw_diamond_diagram(on)


## Page 1: One diamond taken apart — Border Bonus, Main Power, Helper Boost, Ink Energy, button & gold flash.
func _draw_diamond_diagram(on: Control) -> void:
	var center: Vector2 = Vector2(260.0, 230.0)
	var iron: Color = AtelierTheme.sign_fill(ScribeSignResource.Sign.SIGN_IRON_ROOT)
	var hearth: Color = AtelierTheme.sign_fill(ScribeSignResource.Sign.SIGN_WARM_HEARTH)
	var font: Font = ThemeDB.fallback_font
	# 4: Helper Boost (Tuck), peeking out underneath.
	_diamond(on, center + Vector2(0.0, 132.0), 74.0, Color("#2A2018"), hearth, 4.0)
	# 3: Border Bonus (Place-Card frame).
	_diamond(on, center, 165.0, Color("#1E1711"), iron, 8.0)
	# 2: Main Power in the middle.
	_diamond(on, center, 102.0, Color("#2C1A0C"), AtelierTheme.GILT, 5.0)
	for stone: int in 3:
		var at: Vector2 = center + Vector2(0.0, 34.0 - float(stone) * 22.0)
		on.draw_circle(at, 28.0 - float(stone) * 7.0, InkCardFace.STONE[stone])
	on.draw_polyline(InkCardFace._quad(center + Vector2(-52, -52), center + Vector2(0, -30), center + Vector2(48, 38)), AtelierTheme.sign_text(ScribeSignResource.Sign.SIGN_IRON_ROOT), 8.0, true)
	# 5: Ink Energy dots on top.
	for dot: int in 2:
		var at: Vector2 = center + Vector2(-16.0 + float(dot) * 32.0, -188.0)
		on.draw_circle(at, 13.0, InkCardFace.DROP_EDGE)
		on.draw_circle(at, 10.0, InkCardFace.DROP)
	# 1: Button on its tip.
	on.draw_string(font, center + Vector2(-30.0, 150.0), "R", HORIZONTAL_ALIGNMENT_CENTER, 60.0, 34, AtelierTheme.INK)
	# 6: Gold flash ring.
	var flash: float = 0.5 + 0.5 * sin(_age * 4.0)
	on.draw_arc(center, 196.0, 0.0, TAU, 64, Color(AtelierTheme.GOLD, 0.25 + 0.5 * flash), 6.0)
	for index: int in TAGS.size():
		var at: Vector2 = TAGS[index]
		on.draw_circle(at, 19.0, AtelierTheme.ROW_CHOSEN)
		on.draw_arc(at, 19.0, 0.0, TAU, 24, AtelierTheme.GOLD, 2.5)
		on.draw_string(font, at + Vector2(-19.0, 8.0), str(index + 1), HORIZONTAL_ALIGNMENT_CENTER, 38.0, 22, AtelierTheme.GOLD)


## Page 2: Hero & Gear Seals — Weapon, Shield & Cloak slots with glowing Seal badges.
func _draw_seals_diagram(on: Control) -> void:
	var font: Font = ThemeDB.fallback_font
	var items: Array[Array] = [
		[Vector2(260.0, 95.0), "WEAPON SEAL", "Stronger hits & stagger", AtelierTheme.sign_fill(ScribeSignResource.Sign.SIGN_WARM_HEARTH)],
		[Vector2(260.0, 235.0), "SHIELD / OFF-HAND", "Blocks Sign hits & stuns", AtelierTheme.sign_fill(ScribeSignResource.Sign.SIGN_STAR_TIDE)],
		[Vector2(260.0, 375.0), "CLOAK / MANTLE", "Faster movement & footing", AtelierTheme.sign_fill(ScribeSignResource.Sign.SIGN_RIME_GALE)],
	]
	for index: int in items.size():
		var row: Array = items[index]
		var center: Vector2 = row[0]
		var col: Color = row[3]
		var box: Rect2 = Rect2(center - Vector2(210.0, 48.0), Vector2(420.0, 96.0))
		on.draw_rect(box, Color("#1E1711"), true)
		on.draw_rect(box, col, false, 3.0)
		_diamond(on, center - Vector2(150.0, 0.0), 28.0, col.darkened(0.4), AtelierTheme.GOLD, 2.5)
		on.draw_string(font, center + Vector2(-105.0, -6.0), String(row[1]), HORIZONTAL_ALIGNMENT_LEFT, 300.0, 22, AtelierTheme.GOLD)
		on.draw_string(font, center + Vector2(-105.0, 22.0), String(row[2]), HORIZONTAL_ALIGNMENT_LEFT, 300.0, 18, AtelierTheme.INK)
		on.draw_circle(box.position + Vector2(18.0, 18.0), 15.0, AtelierTheme.ROW_CHOSEN)
		on.draw_arc(box.position + Vector2(18.0, 18.0), 15.0, 0.0, TAU, 20, AtelierTheme.GOLD, 2.0)
		on.draw_string(font, box.position + Vector2(0.0, 25.0), str(index + 2), HORIZONTAL_ALIGNMENT_CENTER, 36.0, 18, AtelierTheme.GOLD)


## Page 3: Using Powers in a Fight — 3-Beat Combo Pips, Gold Flash Ring, & Calm Halo.
func _draw_fight_diagram(on: Control) -> void:
	var font: Font = ThemeDB.fallback_font
	var center: Vector2 = Vector2(260.0, 180.0)
	var pulse: float = 0.5 + 0.5 * sin(_age * 5.0)
	on.draw_arc(center, 118.0 + pulse * 10.0, 0.0, TAU, 48, Color(AtelierTheme.GOLD, 0.35 + 0.5 * pulse), 6.0)
	_diamond(on, center, 86.0, Color("#241910"), AtelierTheme.GOLD, 4.0)
	on.draw_string(font, center + Vector2(-80.0, 8.0), "E / R", HORIZONTAL_ALIGNMENT_CENTER, 160.0, 28, AtelierTheme.GOLD)
	on.draw_string(font, center + Vector2(-140.0, 118.0), "Press on Gold Flash!", HORIZONTAL_ALIGNMENT_CENTER, 280.0, 20, AtelierTheme.INK)
	# Combo pips: J -> J -> K
	var pip_y: float = 360.0
	var labels: Array[String] = ["J", "J", "K!"]
	for step: int in 3:
		var x: float = 130.0 + float(step) * 130.0
		if step < 2:
			on.draw_line(Vector2(x + 26.0, pip_y), Vector2(x + 104.0, pip_y), AtelierTheme.GOLD, 3.0)
		on.draw_circle(Vector2(x, pip_y), 26.0, Color("#241910"))
		on.draw_arc(Vector2(x, pip_y), 26.0, 0.0, TAU, 24, AtelierTheme.GOLD, 3.0)
		on.draw_string(font, Vector2(x - 26.0, pip_y + 8.0), labels[step], HORIZONTAL_ALIGNMENT_CENTER, 52.0, 22, AtelierTheme.GOLD)
	on.draw_string(font, Vector2(60.0, 420.0), "3-Beat Combo Finisher", HORIZONTAL_ALIGNMENT_CENTER, 400.0, 20, AtelierTheme.INK_MUTED)


static func _diamond(on: Control, center: Vector2, r: float, fill: Color, edge: Color, width: float) -> void:
	var points: PackedVector2Array = PackedVector2Array([center + Vector2(0.0, -r), center + Vector2(r, 0.0), center + Vector2(0.0, r), center + Vector2(-r, 0.0)])
	on.draw_colored_polygon(points, fill)
	points.append(points[0])
	on.draw_polyline(points, edge, width, true)
