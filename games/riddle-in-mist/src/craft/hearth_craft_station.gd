class_name HearthCraftStation
extends Node

## High-stakes diegetic Hearth-Craft station (ADR-010, SPEC.md §5.3, hearth_craft.html v2).
## Enforces exact recipe step order and ember-heat sweet spot judged diegetically
## (zero floating numeric heat bars), protects non-common quest ingredients on ruin,
## unlocks 3-second Swift Craft on mastery, and clears Chilled/Soaked + restores vitality on seat.

const CRAFT_DATA_DIR: String = "res://data/craft"
const DEFAULT_RECIPE_ID: StringName = &"recipe_rowan_ash_cord"
const AMBIENT_HEAT: float = 18.0
const MAX_HEAT: float = 100.0
const INITIAL_WHISPER: String = "Start with the tallow in the cold pot—follow your book's order carefully."
const FRESH_POT_WHISPER: String = "Fresh pot over calm embers. Start with the Mutton Tallow from the shelf."

const FALLBACK_INGREDIENT_PATHS: Array[String] = [
	"res://data/craft/ing_mutton_tallow.tres",
	"res://data/craft/ing_rowan_bark.tres",
	"res://data/craft/ing_bog_salt.tres",
	"res://data/craft/ing_braided_hemp.tres",
]
const FALLBACK_RECIPE_PATHS: Array[String] = [
	"res://data/craft/recipe_rowan_ash_cord.tres",
]
const SHELF_ORDER: Array[StringName] = [
	&"ing_mutton_tallow",
	&"ing_rowan_bark",
	&"ing_bog_salt",
	&"ing_braided_hemp",
]


class _HearthPotCanvas:
	extends Control

	var pot_heat: float = 18.0
	var sweet_min: float = 52.0
	var sweet_max: float = 84.0
	var scorch_threshold: float = 92.0
	var current_step: int = 0
	var is_ruined: bool = false
	var ruin_cause: StringName = &""
	var is_completed: bool = false
	var anim_time: float = 0.0
	var bellows_pump_anim: float = 0.0

	func _init() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		custom_minimum_size = Vector2(480.0, 272.0)
		size_flags_horizontal = Control.SIZE_EXPAND_FILL
		size_flags_vertical = Control.SIZE_EXPAND_FILL

	func _draw() -> void:
		var w: float = maxf(size.x, 360.0)
		var h: float = maxf(size.y, 260.0)
		var cx: float = w * 0.5
		var pot_cy: float = h * 0.44
		var heat_norm: float = clampf((pot_heat - 18.0) / (100.0 - 18.0), 0.0, 1.0)

		# Stone hearth arch vignette
		var arch_rect: Rect2 = Rect2(Vector2(cx - 210.0, 12.0), Vector2(420.0, h - 24.0))
		draw_rect(arch_rect, Color(0.11, 0.07, 0.05, 0.85), true)
		draw_rect(arch_rect, Color(0.32, 0.22, 0.15, 0.90), false, 3.0)

		# Hanging iron chain
		draw_line(Vector2(cx, 12.0), Vector2(cx, pot_cy - 54.0), Color(0.24, 0.20, 0.18, 1.0), 4.0, true)

		# Peat ember bed beneath pot
		var ember_y: float = pot_cy + 86.0
		var ember_col: Color = _compute_ember_color()
		_draw_filled_ellipse(Vector2(cx, ember_y), 148.0, 26.0, ember_col)

		# Dancing flames scaling continuously with pot_heat (plus flare on bellows pump)
		var pump_boost: float = sin(clampf(bellows_pump_anim, 0.0, 1.0) * PI) * 0.25
		var flame_scale: float = (0.36 + heat_norm * 0.92 + pump_boost)
		var sway: float = sin(anim_time * 6.5) * 7.0 * flame_scale
		var outer_h: float = 72.0 * flame_scale
		var inner_h: float = 48.0 * flame_scale
		var outer_flame: PackedVector2Array = PackedVector2Array([
			Vector2(cx - 64.0 * flame_scale, ember_y - 4.0),
			Vector2(cx - 24.0 * flame_scale + sway * 0.6, ember_y - outer_h * 0.85),
			Vector2(cx + sway, ember_y - outer_h),
			Vector2(cx + 26.0 * flame_scale + sway * 0.5, ember_y - outer_h * 0.78),
			Vector2(cx + 64.0 * flame_scale, ember_y - 4.0),
		])
		draw_colored_polygon(outer_flame, Color(0.88, 0.39, 0.11, 0.78))

		var inner_flame: PackedVector2Array = PackedVector2Array([
			Vector2(cx - 34.0 * flame_scale, ember_y - 2.0),
			Vector2(cx - sway * 0.5, ember_y - inner_h),
			Vector2(cx + 34.0 * flame_scale, ember_y - 2.0),
		])
		draw_colored_polygon(inner_flame, Color(0.98, 0.76, 0.34, 0.86))

		# Rising steam (golden sweet spot), sour grey wisps (wrong order/cold), or dark scorch smoke (overheating/scorched)
		if is_ruined and (ruin_cause == &"wrong_order" or ruin_cause == &"cold"):
			_draw_smoke_wisps(cx, pot_cy - 54.0, Color(0.62, 0.58, 0.52, 0.55), 4.0)
		elif is_ruined or pot_heat > sweet_max:
			_draw_smoke_wisps(cx, pot_cy - 54.0, Color(0.18, 0.12, 0.10, 0.82), 7.5)
		elif current_step >= 1 and pot_heat >= sweet_min:
			_draw_smoke_wisps(cx, pot_cy - 54.0, Color(0.99, 0.90, 0.72, 0.65), 3.0)
		elif current_step >= 1 and pot_heat >= 34.0:
			_draw_smoke_wisps(cx, pot_cy - 54.0, Color(0.86, 0.80, 0.72, 0.32), 2.0)

		# Suspended cast-iron pot body
		var pot_poly: PackedVector2Array = PackedVector2Array([
			Vector2(cx - 98.0, pot_cy - 44.0),
			Vector2(cx + 98.0, pot_cy - 44.0),
			Vector2(cx + 80.0, pot_cy + 46.0),
			Vector2(cx + 36.0, pot_cy + 64.0),
			Vector2(cx - 36.0, pot_cy + 64.0),
			Vector2(cx - 80.0, pot_cy + 46.0),
		])
		draw_colored_polygon(pot_poly, Color(0.15, 0.12, 0.11, 1.0))
		var pot_outline: PackedVector2Array = PackedVector2Array([
			pot_poly[0], pot_poly[1], pot_poly[2], pot_poly[3], pot_poly[4], pot_poly[5], pot_poly[0],
		])
		draw_polyline(pot_outline, Color(0.42, 0.33, 0.26, 1.0), 3.0, true)

		# Smoothly interpolated liquid wax surface
		var liq_col: Color = _compute_liquid_color()
		_draw_filled_ellipse(Vector2(cx, pot_cy - 44.0), 94.0, 21.0, liq_col)
		_draw_ellipse_outline(Vector2(cx, pot_cy - 44.0), 94.0, 21.0, Color(0.55, 0.44, 0.34, 1.0), 2.4)

		# Golden shimmer halo inside pot when in sweet spot
		if not is_ruined and ((current_step >= 1 and pot_heat >= sweet_min and pot_heat <= sweet_max) or is_completed):
			var shimmer: float = 0.65 + 0.30 * sin(anim_time * 5.0)
			_draw_ellipse_outline(
				Vector2(cx, pot_cy - 44.0),
				78.0,
				14.0,
				Color(1.0, 0.89, 0.56, shimmer),
				3.0
			)

		# Leather hand-bellows silhouette on left that squeezes when pumped
		var bx: float = cx - 156.0
		var by: float = ember_y - 10.0
		var squeeze: float = 1.0 - sin(clampf(bellows_pump_anim, 0.0, 1.0) * PI) * 0.30
		var bellows_poly: PackedVector2Array = PackedVector2Array([
			Vector2(bx - 28.0, by - 18.0 * squeeze),
			Vector2(bx + 26.0, by - 5.0 * squeeze),
			Vector2(bx + 26.0, by + 5.0 * squeeze),
			Vector2(bx - 28.0, by + 18.0 * squeeze),
		])
		draw_colored_polygon(bellows_poly, Color(0.38, 0.22, 0.13, 1.0))
		draw_polyline(
			PackedVector2Array([bellows_poly[0], bellows_poly[1], bellows_poly[2], bellows_poly[3], bellows_poly[0]]),
			Color(0.84, 0.59, 0.34, 0.90),
			2.0,
			true
		)
		draw_rect(Rect2(Vector2(bx + 26.0, by - 3.5), Vector2(22.0, 7.0)), Color(0.54, 0.50, 0.46, 1.0), true)

		# --- Diegetic Hearth Ember-Warmth Grate (3 visual zones: Cold · Golden Honey · Scorch) ---
		var grate_w: float = 340.0
		var grate_x0: float = cx - grate_w * 0.5
		var grate_y: float = h - 38.0
		var grate_h: float = 14.0

		var cold_end_t: float = clampf((sweet_min - 18.0) / (100.0 - 18.0), 0.0, 1.0)
		var sweet_end_t: float = clampf((sweet_max - 18.0) / (100.0 - 18.0), 0.0, 1.0)
		var scorch_start_t: float = clampf((scorch_threshold - 18.0) / (100.0 - 18.0), 0.0, 1.0)

		# Cold ash band
		draw_rect(Rect2(Vector2(grate_x0, grate_y), Vector2(grate_w * cold_end_t, grate_h)), Color(0.36, 0.34, 0.32, 0.90), true)
		# Warm golden honey sweet-spot band
		draw_rect(
			Rect2(Vector2(grate_x0 + grate_w * cold_end_t, grate_y), Vector2(grate_w * (sweet_end_t - cold_end_t), grate_h)),
			Color(0.90, 0.65, 0.24, 0.95),
			true
		)
		# Caution ember band (84..92)
		draw_rect(
			Rect2(Vector2(grate_x0 + grate_w * sweet_end_t, grate_y), Vector2(grate_w * (scorch_start_t - sweet_end_t), grate_h)),
			Color(0.76, 0.31, 0.14, 0.92),
			true
		)
		# Scorch band (>= 92)
		draw_rect(
			Rect2(Vector2(grate_x0 + grate_w * scorch_start_t, grate_y), Vector2(grate_w * (1.0 - scorch_start_t), grate_h)),
			Color(0.45, 0.10, 0.09, 0.95),
			true
		)
		# Iron grate frame
		draw_rect(Rect2(Vector2(grate_x0, grate_y), Vector2(grate_w, grate_h)), Color(0.86, 0.76, 0.62, 0.55), false, 1.5)

		# Live glowing ember pip showing exact current fire warmth & cooling drift
		var marker_x: float = grate_x0 + grate_w * heat_norm
		draw_circle(Vector2(marker_x, grate_y + grate_h * 0.5), 9.0, Color(0.10, 0.06, 0.04, 0.92))
		draw_circle(Vector2(marker_x, grate_y + grate_h * 0.5), 6.5, Color(1.0, 0.93, 0.72, 1.0))

		# Hand-inked zone captions beneath the hearth grate (plain English, zero clinical numbers)
		var font: Font = ThemeDB.fallback_font
		if font != null:
			var lbl_y: float = grate_y + grate_h + 15.0
			draw_string(font, Vector2(grate_x0 + 4.0, lbl_y), "Cold", HORIZONTAL_ALIGNMENT_LEFT, -1.0, 11, Color(0.75, 0.72, 0.68, 0.90))
			var gold_cx: float = grate_x0 + grate_w * ((cold_end_t + sweet_end_t) * 0.5)
			var gold_w: float = font.get_string_size("Golden Honey", HORIZONTAL_ALIGNMENT_LEFT, -1.0, 11).x
			draw_string(font, Vector2(gold_cx - gold_w * 0.5, lbl_y), "Golden Honey", HORIZONTAL_ALIGNMENT_LEFT, -1.0, 11, Color(0.98, 0.84, 0.52, 0.98))
			var scorch_txt: String = "Scorch"
			var scorch_w: float = font.get_string_size(scorch_txt, HORIZONTAL_ALIGNMENT_LEFT, -1.0, 11).x
			draw_string(font, Vector2(grate_x0 + grate_w - scorch_w, lbl_y), scorch_txt, HORIZONTAL_ALIGNMENT_LEFT, -1.0, 11, Color(0.94, 0.48, 0.40, 0.95))

	func _compute_ember_color() -> Color:
		if pot_heat >= sweet_max:
			return Color(0.68, 0.16, 0.08, 0.95)
		if pot_heat >= sweet_min:
			return Color(0.58, 0.24, 0.08, 0.95)
		var t: float = clampf((pot_heat - 18.0) / maxf(1.0, sweet_min - 18.0), 0.0, 1.0)
		return Color(0.28, 0.11, 0.05, 0.92).lerp(Color(0.55, 0.22, 0.08, 0.95), t)

	func _compute_liquid_color() -> Color:
		if is_ruined:
			if ruin_cause == &"wrong_order" or ruin_cause == &"cold":
				return Color(0.46, 0.43, 0.39, 1.0)
			return Color(0.11, 0.07, 0.07, 1.0)
		if is_completed:
			return Color(0.94, 0.70, 0.32, 1.0)
		if current_step == 0:
			return Color(0.18, 0.16, 0.15, 1.0)
		if pot_heat > sweet_max:
			return Color(0.50, 0.14, 0.08, 1.0)
		if pot_heat >= sweet_min:
			return Color(0.91, 0.67, 0.27, 1.0)
		var warm_t: float = clampf((pot_heat - 18.0) / maxf(1.0, sweet_min - 18.0), 0.0, 1.0)
		return Color(0.64, 0.59, 0.52, 1.0).lerp(Color(0.86, 0.72, 0.40, 1.0), warm_t)

	func _draw_smoke_wisps(cx: float, base_y: float, col: Color, width: float) -> void:
		for idx: int in range(3):
			var phase: float = fmod(anim_time * 0.55 + float(idx) * 0.33, 1.0)
			var ox: float = (float(idx) - 1.0) * 34.0
			var y0: float = base_y - phase * 48.0
			var y1: float = y0 - 26.0
			var y2: float = y0 - 52.0
			var wave: float = sin(anim_time * 3.0 + float(idx) * 2.1) * 9.0
			var alpha: float = sin(phase * PI) * col.a
			var wisp_col: Color = Color(col.r, col.g, col.b, alpha)
			var pts: PackedVector2Array = PackedVector2Array([
				Vector2(cx + ox, y0),
				Vector2(cx + ox - wave, y1),
				Vector2(cx + ox + wave * 0.7, y2),
			])
			draw_polyline(pts, wisp_col, width, true)

	func _draw_filled_ellipse(center: Vector2, rx: float, ry: float, col: Color) -> void:
		var pts: PackedVector2Array = PackedVector2Array()
		var segs: int = 24
		for i: int in range(segs):
			var a: float = (float(i) / float(segs)) * TAU
			pts.append(center + Vector2(cos(a) * rx, sin(a) * ry))
		draw_colored_polygon(pts, col)

	func _draw_ellipse_outline(center: Vector2, rx: float, ry: float, col: Color, width: float) -> void:
		var pts: PackedVector2Array = PackedVector2Array()
		var segs: int = 24
		for i: int in range(segs + 1):
			var a: float = (float(i) / float(segs)) * TAU
			pts.append(center + Vector2(cos(a) * rx, sin(a) * ry))
		draw_polyline(pts, col, width, true)

var recipes_by_id: Dictionary[StringName, HearthRecipe] = {}
var ingredients_by_id: Dictionary[StringName, IngredientDefinition] = {}

var active_recipe: HearthRecipe = null
var is_seated: bool = false
var current_step_index: int = 0
var pot_heat: float = AMBIENT_HEAT
var is_ruined: bool = false
var ruin_cause: StringName = &""
var is_completed: bool = false
var used_in_batch: Array[StringName] = []
var last_whisper: String = INITIAL_WHISPER
var swift_craft_hold_elapsed: float = 0.0

var _registries_loaded: bool = false
var _is_swift_button_held: bool = false

## Diegetic CanvasLayer UI references (zero floating heat progress bar)
var _overlay_layer: CanvasLayer = null
var _guidebook_title_label: Label = null
var _guidebook_intro_label: Label = null
var _steps_container: VBoxContainer = null
var _satchel_label: Label = null
var _swift_button: Button = null
var _swift_fill_rect: ColorRect = null
var _pot_canvas: _HearthPotCanvas = null
var _pot_cue_label: Label = null
var _whisper_panel: PanelContainer = null
var _whisper_style: StyleBoxFlat = null
var _whisper_label: Label = null
var _scrub_button: Button = null
var _bellows_button: Button = null
var _leave_button: Button = null
var _ingredient_buttons: Dictionary[StringName, Button] = {}
var _bellows_player: AudioStreamPlayer = null
var _bellows_wav: AudioStreamWAV = null


func _ready() -> void:
	_ensure_registries_loaded()
	_setup_bellows_audio()
	_build_diegetic_ui()
	_refresh_ui()


func _process(delta: float) -> void:
	if not is_seated:
		return
	step_heat(delta)
	if _pot_canvas != null:
		_pot_canvas.anim_time += maxf(0.0, delta)
		if _pot_canvas.bellows_pump_anim > 0.0:
			_pot_canvas.bellows_pump_anim = maxf(0.0, _pot_canvas.bellows_pump_anim - delta * 3.8)
		_pot_canvas.queue_redraw()
	if _is_swift_button_held:
		var _finished: bool = step_swift_craft(true, delta)


func _input(event: InputEvent) -> void:
	if not is_seated:
		return
	var should_pump: bool = false
	if event is InputEventKey:
		var key_ev: InputEventKey = event as InputEventKey
		if key_ev.pressed and not key_ev.echo and key_ev.physical_keycode == KEY_SPACE:
			should_pump = true
	elif event is InputEventJoypadButton:
		var joy_ev: InputEventJoypadButton = event as InputEventJoypadButton
		if joy_ev.pressed and (joy_ev.button_index == JOY_BUTTON_A or event.is_action_pressed(&"mantle", false, false)):
			should_pump = true
	elif event.is_action_pressed(&"mantle", false, false):
		should_pump = true

	if should_pump:
		pump_bellows()
		var vp: Viewport = get_viewport()
		if vp != null:
			vp.set_input_as_handled()


func _ensure_registries_loaded() -> void:
	if _registries_loaded:
		return
	_registries_loaded = true
	recipes_by_id.clear()
	ingredients_by_id.clear()

	var paths: Array[String] = _discover_craft_tres_paths()
	for path: String in paths:
		_load_craft_resource(path)

	if ingredients_by_id.is_empty():
		for path: String in FALLBACK_INGREDIENT_PATHS:
			_load_craft_resource(path)
	if recipes_by_id.is_empty():
		for path: String in FALLBACK_RECIPE_PATHS:
			_load_craft_resource(path)

	if active_recipe == null and recipes_by_id.has(DEFAULT_RECIPE_ID):
		active_recipe = recipes_by_id[DEFAULT_RECIPE_ID]


func _discover_craft_tres_paths() -> Array[String]:
	var found: Array[String] = []
	var dir: DirAccess = DirAccess.open(CRAFT_DATA_DIR)
	if dir == null:
		return found
	var err: Error = dir.list_dir_begin()
	if err != OK:
		return found
	var file_name: String = dir.get_next()
	while not file_name.is_empty():
		if not dir.current_is_dir() and file_name.ends_with(".tres"):
			found.append(CRAFT_DATA_DIR.path_join(file_name))
		file_name = dir.get_next()
	dir.list_dir_end()
	found.sort()
	return found


func _load_craft_resource(path: String) -> void:
	if not ResourceLoader.exists(path):
		return
	var res: Resource = load(path)
	if res is IngredientDefinition:
		var ing: IngredientDefinition = res as IngredientDefinition
		if ing.ingredient_id != &"":
			ingredients_by_id[ing.ingredient_id] = ing
	elif res is HearthRecipe:
		var rec: HearthRecipe = res as HearthRecipe
		if rec.recipe_id != &"":
			recipes_by_id[rec.recipe_id] = rec


func seat_at_hearth(recipe_id: StringName = DEFAULT_RECIPE_ID) -> void:
	_ensure_registries_loaded()
	if recipes_by_id.has(recipe_id):
		active_recipe = recipes_by_id[recipe_id]
	elif recipes_by_id.has(DEFAULT_RECIPE_ID):
		active_recipe = recipes_by_id[DEFAULT_RECIPE_ID]

	is_seated = true
	WorldState.set_at_hearth(true)
	WorldState.set_chilled_soaked(false)
	WorldState.restore_full_vitality()

	current_step_index = 0
	is_ruined = false
	ruin_cause = &""
	is_completed = false
	pot_heat = AMBIENT_HEAT
	used_in_batch.clear()
	swift_craft_hold_elapsed = 0.0
	_is_swift_button_held = false
	last_whisper = INITIAL_WHISPER

	if _overlay_layer != null:
		_overlay_layer.visible = true
	_refresh_ui()

	var emitted_recipe_id: StringName = active_recipe.recipe_id if active_recipe != null else recipe_id
	EventBus.hearth_craft_started.emit(emitted_recipe_id)


func leave_hearth() -> void:
	var was_seated: bool = is_seated
	_is_swift_button_held = false
	swift_craft_hold_elapsed = 0.0
	if _overlay_layer != null:
		_overlay_layer.visible = false
	is_seated = false
	WorldState.set_at_hearth(false)
	if was_seated:
		var emitted_recipe_id: StringName = active_recipe.recipe_id if active_recipe != null else &""
		EventBus.hearth_craft_ended.emit(emitted_recipe_id)


func step_heat(delta: float) -> void:
	_ensure_registries_loaded()
	if active_recipe == null or delta <= 0.0:
		return
	if is_ruined or is_completed:
		return

	if current_step_index >= 1 and pot_heat >= active_recipe.scorch_heat_threshold:
		_ruin_batch("You stoked the embers too hot—thick black smoke scorched the wax!", &"")
		return

	var cool_rate: float = maxf(0.0, active_recipe.cooling_rate_per_sec)
	if pot_heat > AMBIENT_HEAT:
		pot_heat = maxf(AMBIENT_HEAT, pot_heat - cool_rate * delta)
	elif pot_heat < AMBIENT_HEAT:
		pot_heat = minf(AMBIENT_HEAT, pot_heat + cool_rate * delta)

	if current_step_index >= 1 and pot_heat >= active_recipe.scorch_heat_threshold:
		_ruin_batch("You stoked the embers too hot—thick black smoke scorched the wax!", &"", &"scorch")
		return

	_refresh_pot_visuals()


func pump_bellows() -> void:
	_ensure_registries_loaded()
	if active_recipe == null or is_ruined or is_completed:
		return

	pot_heat = minf(MAX_HEAT, pot_heat + active_recipe.bellows_heat_impulse)
	if _pot_canvas != null:
		_pot_canvas.bellows_pump_anim = 1.0
	_play_bellows_whoosh()

	if current_step_index >= 1 and pot_heat >= active_recipe.scorch_heat_threshold:
		_ruin_batch("You stoked the embers too hot—thick black smoke scorched the wax!", &"", &"scorch")
		return

	if current_step_index == 1 and pot_heat >= active_recipe.sweet_spot_min_heat and pot_heat <= active_recipe.sweet_spot_max_heat:
		last_whisper = "There—see that warm honey glow and steady steam? Add the Rowan Bark now!"
	elif current_step_index >= 1 and pot_heat > active_recipe.sweet_spot_max_heat:
		last_whisper = "Easy on the bellows! It's starting to smoke—let it breathe a second!"

	_refresh_ui()


func add_ingredient(ingredient_id: StringName) -> bool:
	_ensure_registries_loaded()
	if active_recipe == null or is_ruined or is_completed:
		return false
	if ingredient_id == &"":
		return false
	if current_step_index < 0 or current_step_index >= active_recipe.steps.size():
		return false

	if WorldState.get_item_count(ingredient_id) <= 0:
		var missing_name: String = _get_ingredient_display_name(ingredient_id)
		last_whisper = "Out of %s! Forage more in the glen before trying again." % missing_name
		_refresh_ui()
		return false

	if current_step_index >= 1 and pot_heat >= active_recipe.scorch_heat_threshold:
		_ruin_batch("The pot was scorching hot—thick black smoke ruined the batch!", ingredient_id, &"scorch")
		return false

	var step: HearthRecipeStep = active_recipe.steps[current_step_index]
	if step == null:
		return false

	if step.required_ingredient_id != ingredient_id:
		var wrong_note: String = _resolve_wrong_order_note(ingredient_id, step)
		_ruin_batch(wrong_note, ingredient_id, &"wrong_order")
		return false

	if pot_heat < step.min_heat_required:
		var cold_note: String = step.cold_failure_note if not step.cold_failure_note.is_empty() else "The wax was too cool for this step!"
		_ruin_batch(cold_note, ingredient_id, &"cold")
		return false

	if pot_heat > step.max_heat_allowed:
		var hot_note: String = step.hot_failure_note if not step.hot_failure_note.is_empty() else "The pot was too hot and scorched the ingredient!"
		_ruin_batch(hot_note, ingredient_id, &"scorch")
		return false

	used_in_batch.append(ingredient_id)
	var completed_step_idx: int = current_step_index
	current_step_index += 1
	last_whisper = step.crofter_whisper

	EventBus.hearth_craft_step_completed.emit(active_recipe.recipe_id, completed_step_idx, step.crofter_whisper)

	if current_step_index >= active_recipe.steps.size():
		_complete_hand_craft()
	else:
		_refresh_ui()

	return true


func scrub_pot() -> void:
	current_step_index = 0
	is_ruined = false
	ruin_cause = &""
	is_completed = false
	pot_heat = AMBIENT_HEAT
	used_in_batch.clear()
	swift_craft_hold_elapsed = 0.0
	_is_swift_button_held = false
	last_whisper = FRESH_POT_WHISPER
	_refresh_ui()


func can_swift_craft() -> bool:
	_ensure_registries_loaded()
	if active_recipe == null or is_ruined or is_completed:
		return false
	if not WorldState.is_recipe_mastered(active_recipe.recipe_id):
		return false
	for req_id: StringName in active_recipe.required_ingredients.keys():
		var req_count: int = active_recipe.required_ingredients[req_id]
		if WorldState.get_item_count(req_id) < req_count:
			return false
	return true


func step_swift_craft(is_holding: bool, delta: float) -> bool:
	_ensure_registries_loaded()
	if not is_holding or not can_swift_craft():
		swift_craft_hold_elapsed = 0.0
		_refresh_swift_fill()
		return false

	swift_craft_hold_elapsed += maxf(0.0, delta)
	var duration: float = active_recipe.swift_craft_duration_sec if active_recipe.swift_craft_duration_sec > 0.0 else 3.0

	if swift_craft_hold_elapsed >= duration:
		swift_craft_hold_elapsed = 0.0
		_is_swift_button_held = false
		_consume_all_recipe_ingredients()
		var _new_count: int = WorldState.add_item(active_recipe.output_item_id, 1)
		if WorldState.equipped_belt_item_id == &"":
			WorldState.set_belt_tool(active_recipe.output_item_id)
		current_step_index = active_recipe.steps.size()
		is_completed = true
		pot_heat = 66.0
		last_whisper = "Swift Craft complete—warm wax sealed cleanly onto your cord."
		EventBus.hearth_craft_completed.emit(active_recipe.recipe_id, active_recipe.output_item_id, true)
		EventBus.folio_notification_requested.emit(
			"Swift Craft Complete",
			"%s added to Belt" % active_recipe.display_name
		)
		_refresh_ui()
		return true

	_refresh_swift_fill()
	return false


func get_pot_visual_state() -> StringName:
	if is_ruined:
		return &"ruined"
	if is_completed:
		return &"completed"
	if current_step_index == 0:
		return &"empty"
	if active_recipe == null:
		return &"cold"
	if pot_heat > active_recipe.sweet_spot_max_heat:
		return &"overheating"
	if pot_heat >= active_recipe.sweet_spot_min_heat:
		return &"sweet_spot"
	return &"cold"


func get_overlay_canvas_layer() -> CanvasLayer:
	return _overlay_layer


func _complete_hand_craft() -> void:
	_consume_all_recipe_ingredients()
	var _new_count: int = WorldState.add_item(active_recipe.output_item_id, 1)
	if WorldState.equipped_belt_item_id == &"":
		WorldState.set_belt_tool(active_recipe.output_item_id)
	var _newly_mastered: bool = WorldState.mark_recipe_mastered(active_recipe.recipe_id)
	is_completed = true
	EventBus.hearth_craft_completed.emit(active_recipe.recipe_id, active_recipe.output_item_id, false)
	EventBus.folio_notification_requested.emit(
		"Belt Tool Crafted",
		"%s — Swift Craft Unlocked!" % active_recipe.display_name
	)
	_refresh_ui()


func _consume_all_recipe_ingredients() -> void:
	if active_recipe == null:
		return
	for req_id: StringName in active_recipe.required_ingredients.keys():
		var req_count: int = active_recipe.required_ingredients[req_id]
		var _consumed: bool = WorldState.consume_item(req_id, req_count)


func _ruin_batch(reason: String, attempted_ingredient_id: StringName, cause: StringName = &"scorch") -> void:
	if active_recipe == null or is_ruined or is_completed:
		return

	is_ruined = true
	ruin_cause = cause
	_is_swift_button_held = false
	swift_craft_hold_elapsed = 0.0

	var involved: Array[StringName] = []
	for used_id: StringName in used_in_batch:
		if used_id != &"" and not involved.has(used_id):
			involved.append(used_id)
	if attempted_ingredient_id != &"" and not involved.has(attempted_ingredient_id):
		involved.append(attempted_ingredient_id)

	var consumed_items: Array[StringName] = []
	for item_id: StringName in involved:
		if _is_ingredient_common_forageable(item_id):
			if WorldState.consume_item(item_id, 1):
				consumed_items.append(item_id)

	last_whisper = "Batch ruined! %s" % reason
	EventBus.hearth_craft_ruined.emit(active_recipe.recipe_id, reason, consumed_items)
	_refresh_ui()


func _is_ingredient_common_forageable(ingredient_id: StringName) -> bool:
	if ingredients_by_id.has(ingredient_id):
		var def: IngredientDefinition = ingredients_by_id[ingredient_id]
		return def.is_common_forageable
	return false


func _get_ingredient_display_name(ingredient_id: StringName) -> String:
	if ingredients_by_id.has(ingredient_id):
		var def: IngredientDefinition = ingredients_by_id[ingredient_id]
		return def.display_name
	return String(ingredient_id)


func _resolve_wrong_order_note(attempted_ingredient_id: StringName, expected_step: HearthRecipeStep) -> String:
	if active_recipe != null:
		for candidate: HearthRecipeStep in active_recipe.steps:
			if candidate != null and candidate.required_ingredient_id == attempted_ingredient_id:
				if not candidate.wrong_order_failure_note.is_empty():
					return candidate.wrong_order_failure_note
	if expected_step != null and not expected_step.wrong_order_failure_note.is_empty():
		return expected_step.wrong_order_failure_note
	return "Added an ingredient out of order—the wax spoiled!"


func _build_diegetic_ui() -> void:
	if _overlay_layer != null:
		return

	_overlay_layer = CanvasLayer.new()
	_overlay_layer.name = "HearthCraftOverlay"
	_overlay_layer.layer = 20
	_overlay_layer.visible = false
	add_child(_overlay_layer)

	var root: Control = Control.new()
	root.name = "CraftRoot"
	root.set_anchors_preset(Control.PRESET_FULL_RECT)
	_overlay_layer.add_child(root)

	var backdrop: ColorRect = ColorRect.new()
	backdrop.set_anchors_preset(Control.PRESET_FULL_RECT)
	backdrop.color = Color(0.08, 0.05, 0.03, 0.90)
	root.add_child(backdrop)

	var margin: MarginContainer = MarginContainer.new()
	margin.set_anchors_preset(Control.PRESET_FULL_RECT)
	margin.add_theme_constant_override(&"margin_left", 18)
	margin.add_theme_constant_override(&"margin_top", 16)
	margin.add_theme_constant_override(&"margin_right", 18)
	margin.add_theme_constant_override(&"margin_bottom", 16)
	root.add_child(margin)

	var split: HBoxContainer = HBoxContainer.new()
	split.add_theme_constant_override(&"separation", 20)
	margin.add_child(split)

	# --- LEFT THIRD: Charcoal Wayfarer's Folio Guidebook Leaf ---
	var guidebook_panel: PanelContainer = PanelContainer.new()
	guidebook_panel.name = "GuidebookLeaf"
	guidebook_panel.custom_minimum_size = Vector2(368.0, 0.0)
	guidebook_panel.size_flags_vertical = Control.SIZE_EXPAND_FILL
	var paper_style: StyleBoxFlat = StyleBoxFlat.new()
	paper_style.bg_color = Color(0.90, 0.84, 0.72, 0.98)
	paper_style.border_color = Color(0.59, 0.24, 0.11, 0.75)
	paper_style.border_width_left = 4
	paper_style.border_width_top = 1
	paper_style.border_width_right = 1
	paper_style.border_width_bottom = 1
	paper_style.corner_radius_top_right = 8
	paper_style.corner_radius_bottom_right = 8
	paper_style.content_margin_left = 18
	paper_style.content_margin_right = 16
	paper_style.content_margin_top = 14
	paper_style.content_margin_bottom = 14
	guidebook_panel.add_theme_stylebox_override(&"panel", paper_style)
	split.add_child(guidebook_panel)

	var gb_outer: VBoxContainer = VBoxContainer.new()
	gb_outer.add_theme_constant_override(&"separation", 8)
	guidebook_panel.add_child(gb_outer)

	var gb_scroll: ScrollContainer = ScrollContainer.new()
	gb_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	gb_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	gb_outer.add_child(gb_scroll)

	var gb_vbox: VBoxContainer = VBoxContainer.new()
	gb_vbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	gb_vbox.add_theme_constant_override(&"separation", 7)
	gb_scroll.add_child(gb_vbox)

	var kicker: Label = Label.new()
	kicker.text = "WAYFARER'S FOLIO · CRAFT GUIDE (PAGE VI)"
	kicker.add_theme_font_size_override(&"font_size", 12)
	kicker.add_theme_color_override(&"font_color", Color(0.36, 0.27, 0.21, 1.0))
	gb_vbox.add_child(kicker)

	_guidebook_title_label = Label.new()
	_guidebook_title_label.text = "Rowan-Ash Waxed Cord"
	_guidebook_title_label.add_theme_font_size_override(&"font_size", 20)
	_guidebook_title_label.add_theme_color_override(&"font_color", Color(0.16, 0.12, 0.09, 1.0))
	gb_vbox.add_child(_guidebook_title_label)

	_guidebook_intro_label = Label.new()
	_guidebook_intro_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_guidebook_intro_label.add_theme_font_size_override(&"font_size", 13)
	_guidebook_intro_label.text = "Follow the exact order below and listen to the pot. One wrong step or a scorched fire ruins the batch."
	_guidebook_intro_label.add_theme_color_override(&"font_color", Color(0.36, 0.27, 0.21, 1.0))
	gb_vbox.add_child(_guidebook_intro_label)

	var steps_heading: Label = Label.new()
	steps_heading.text = "EXACT RECIPE STEPS"
	steps_heading.add_theme_font_size_override(&"font_size", 12)
	steps_heading.add_theme_color_override(&"font_color", Color(0.36, 0.27, 0.21, 1.0))
	gb_vbox.add_child(steps_heading)

	_steps_container = VBoxContainer.new()
	_steps_container.add_theme_constant_override(&"separation", 5)
	gb_vbox.add_child(_steps_container)

	var fire_warning: Label = Label.new()
	fire_warning.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	fire_warning.add_theme_font_size_override(&"font_size", 13)
	fire_warning.text = "Watch the Fire: Pump the bellows until the pot shines warm golden honey and hums softly—then dip the cord. Too cold won't melt; red-black smoke burns the wax and wastes your ingredients!"
	fire_warning.add_theme_color_override(&"font_color", Color(0.36, 0.15, 0.07, 1.0))
	gb_vbox.add_child(fire_warning)

	var satchel_heading: Label = Label.new()
	satchel_heading.text = "YOUR SATCHEL"
	satchel_heading.add_theme_font_size_override(&"font_size", 12)
	satchel_heading.add_theme_color_override(&"font_color", Color(0.36, 0.27, 0.21, 1.0))
	gb_vbox.add_child(satchel_heading)

	_satchel_label = Label.new()
	_satchel_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_satchel_label.add_theme_font_size_override(&"font_size", 13)
	_satchel_label.add_theme_color_override(&"font_color", Color(0.16, 0.12, 0.09, 1.0))
	gb_vbox.add_child(_satchel_label)

	var swift_holder: Control = Control.new()
	swift_holder.custom_minimum_size = Vector2(0.0, 38.0)
	gb_outer.add_child(swift_holder)

	_swift_fill_rect = ColorRect.new()
	_swift_fill_rect.color = Color(0.77, 0.42, 0.15, 0.36)
	_swift_fill_rect.anchor_left = 0.0
	_swift_fill_rect.anchor_top = 0.0
	_swift_fill_rect.anchor_bottom = 1.0
	_swift_fill_rect.anchor_right = 0.0
	_swift_fill_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	swift_holder.add_child(_swift_fill_rect)

	_swift_button = Button.new()
	_swift_button.name = "SwiftCraftButton"
	_swift_button.set_anchors_preset(Control.PRESET_FULL_RECT)
	_swift_button.text = "Swift Craft (Master once by hand to unlock)"
	var _e_sd: int = _swift_button.button_down.connect(_on_swift_button_down)
	var _e_su: int = _swift_button.button_up.connect(_on_swift_button_up)
	swift_holder.add_child(_swift_button)

	# --- RIGHT TWO-THIRDS: Hearthstone Shelf, Diegetic Color-Shifting Iron Pot & Bellows ---
	var hearth_vbox: VBoxContainer = VBoxContainer.new()
	hearth_vbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hearth_vbox.size_flags_vertical = Control.SIZE_EXPAND_FILL
	hearth_vbox.add_theme_constant_override(&"separation", 12)
	split.add_child(hearth_vbox)

	var shelf_box: HBoxContainer = HBoxContainer.new()
	shelf_box.name = "IngredientShelf"
	shelf_box.add_theme_constant_override(&"separation", 10)
	hearth_vbox.add_child(shelf_box)

	for ing_id: StringName in SHELF_ORDER:
		var btn: Button = Button.new()
		btn.name = "Shelf_%s" % String(ing_id)
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		btn.custom_minimum_size = Vector2(0.0, 44.0)
		btn.text = _get_ingredient_display_name(ing_id)
		_apply_craft_button_style(
			btn,
			Color(0.16, 0.12, 0.09, 0.96),
			Color(0.25, 0.18, 0.12, 1.0),
			Color(0.62, 0.49, 0.34, 0.85),
			Color(0.95, 0.90, 0.80, 1.0)
		)
		var _e_ing: int = btn.pressed.connect(_on_ingredient_button_pressed.bind(ing_id))
		shelf_box.add_child(btn)
		_ingredient_buttons[ing_id] = btn

	var pot_center: CenterContainer = CenterContainer.new()
	pot_center.size_flags_vertical = Control.SIZE_EXPAND_FILL
	hearth_vbox.add_child(pot_center)

	var pot_vbox: VBoxContainer = VBoxContainer.new()
	pot_vbox.alignment = BoxContainer.ALIGNMENT_CENTER
	pot_vbox.add_theme_constant_override(&"separation", 12)
	pot_center.add_child(pot_vbox)

	_pot_cue_label = Label.new()
	_pot_cue_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_pot_cue_label.add_theme_font_size_override(&"font_size", 15)
	_pot_cue_label.add_theme_color_override(&"font_color", Color(0.95, 0.87, 0.74, 1.0))
	pot_vbox.add_child(_pot_cue_label)

	_pot_canvas = _HearthPotCanvas.new()
	_pot_canvas.name = "IronPotVisual"
	pot_vbox.add_child(_pot_canvas)

	var actions_row: HBoxContainer = HBoxContainer.new()
	actions_row.alignment = BoxContainer.ALIGNMENT_CENTER
	actions_row.add_theme_constant_override(&"separation", 16)
	pot_vbox.add_child(actions_row)

	_bellows_button = Button.new()
	_bellows_button.name = "PumpBellowsButton"
	_bellows_button.custom_minimum_size = Vector2(224.0, 46.0)
	_bellows_button.text = "Pump Bellows (Space)"
	_apply_craft_button_style(
		_bellows_button,
		Color(0.32, 0.17, 0.08, 0.96),
		Color(0.42, 0.22, 0.10, 1.0),
		Color(0.90, 0.60, 0.27, 0.95),
		Color(0.99, 0.92, 0.80, 1.0)
	)
	var _e_bel: int = _bellows_button.pressed.connect(pump_bellows)
	actions_row.add_child(_bellows_button)

	_scrub_button = Button.new()
	_scrub_button.name = "ScrubPotButton"
	_scrub_button.custom_minimum_size = Vector2(194.0, 46.0)
	_scrub_button.text = "Scrub Pot & Try Again"
	_apply_craft_button_style(
		_scrub_button,
		Color(0.18, 0.14, 0.12, 0.94),
		Color(0.26, 0.20, 0.16, 1.0),
		Color(0.50, 0.41, 0.34, 0.85),
		Color(0.88, 0.82, 0.74, 1.0)
	)
	var _e_scr: int = _scrub_button.pressed.connect(scrub_pot)
	actions_row.add_child(_scrub_button)

	# Bottom footer row: Old Mairi whisper on left, quiet ghost Leave Hearth exit separated in bottom-right corner
	var footer_row: HBoxContainer = HBoxContainer.new()
	footer_row.name = "HearthFooterRow"
	footer_row.add_theme_constant_override(&"separation", 20)
	footer_row.alignment = BoxContainer.ALIGNMENT_END
	hearth_vbox.add_child(footer_row)

	_whisper_panel = PanelContainer.new()
	_whisper_panel.name = "OldMairiWhisperBar"
	_whisper_panel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_whisper_style = StyleBoxFlat.new()
	_whisper_style.bg_color = Color(0.07, 0.04, 0.03, 0.82)
	_whisper_style.border_color = Color(0.90, 0.62, 0.29, 1.0)
	_whisper_style.border_width_left = 4
	_whisper_style.content_margin_left = 16
	_whisper_style.content_margin_right = 16
	_whisper_style.content_margin_top = 12
	_whisper_style.content_margin_bottom = 12
	_whisper_panel.add_theme_stylebox_override(&"panel", _whisper_style)
	footer_row.add_child(_whisper_panel)

	_whisper_label = Label.new()
	_whisper_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_whisper_label.add_theme_color_override(&"font_color", Color(0.96, 0.89, 0.78, 1.0))
	_whisper_panel.add_child(_whisper_label)

	_leave_button = Button.new()
	_leave_button.name = "LeaveHearthButton"
	_leave_button.custom_minimum_size = Vector2(150.0, 42.0)
	_leave_button.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	_leave_button.text = "← Leave Hearth"
	_apply_ghost_exit_button_style(_leave_button)
	var _e_lv: int = _leave_button.pressed.connect(leave_hearth)
	footer_row.add_child(_leave_button)


func _apply_craft_button_style(
	btn: Button,
	normal_bg: Color,
	hover_bg: Color,
	border_col: Color,
	font_col: Color
) -> void:
	var normal_style: StyleBoxFlat = StyleBoxFlat.new()
	normal_style.bg_color = normal_bg
	normal_style.border_color = border_col
	normal_style.border_width_left = 2
	normal_style.border_width_top = 2
	normal_style.border_width_right = 2
	normal_style.border_width_bottom = 2
	normal_style.corner_radius_top_left = 5
	normal_style.corner_radius_top_right = 5
	normal_style.corner_radius_bottom_right = 5
	normal_style.corner_radius_bottom_left = 5
	normal_style.content_margin_left = 14
	normal_style.content_margin_right = 14
	btn.add_theme_stylebox_override(&"normal", normal_style)

	var hover_style: StyleBoxFlat = normal_style.duplicate() as StyleBoxFlat
	hover_style.bg_color = hover_bg
	btn.add_theme_stylebox_override(&"hover", hover_style)

	var pressed_style: StyleBoxFlat = normal_style.duplicate() as StyleBoxFlat
	pressed_style.bg_color = normal_bg.darkened(0.18)
	btn.add_theme_stylebox_override(&"pressed", pressed_style)

	btn.add_theme_color_override(&"font_color", font_col)
	btn.add_theme_color_override(&"font_hover_color", Color(1.0, 0.96, 0.88, 1.0))


func _apply_ghost_exit_button_style(btn: Button) -> void:
	var normal_style: StyleBoxFlat = StyleBoxFlat.new()
	normal_style.bg_color = Color(0.08, 0.06, 0.05, 0.25)
	normal_style.border_color = Color(0.82, 0.76, 0.68, 0.36)
	normal_style.border_width_left = 1
	normal_style.border_width_top = 1
	normal_style.border_width_right = 1
	normal_style.border_width_bottom = 1
	normal_style.corner_radius_top_left = 18
	normal_style.corner_radius_top_right = 18
	normal_style.corner_radius_bottom_right = 18
	normal_style.corner_radius_bottom_left = 18
	normal_style.content_margin_left = 16
	normal_style.content_margin_right = 16
	btn.add_theme_stylebox_override(&"normal", normal_style)

	var hover_style: StyleBoxFlat = normal_style.duplicate() as StyleBoxFlat
	hover_style.bg_color = Color(0.82, 0.76, 0.68, 0.14)
	hover_style.border_color = Color(0.92, 0.85, 0.75, 0.72)
	btn.add_theme_stylebox_override(&"hover", hover_style)

	var pressed_style: StyleBoxFlat = normal_style.duplicate() as StyleBoxFlat
	pressed_style.bg_color = Color(0.82, 0.76, 0.68, 0.22)
	btn.add_theme_stylebox_override(&"pressed", pressed_style)

	btn.add_theme_color_override(&"font_color", Color(0.80, 0.75, 0.68, 0.88))
	btn.add_theme_color_override(&"font_hover_color", Color(0.96, 0.91, 0.84, 1.0))


func _on_ingredient_button_pressed(ingredient_id: StringName) -> void:
	var _ok: bool = add_ingredient(ingredient_id)


func _on_swift_button_down() -> void:
	if can_swift_craft():
		_is_swift_button_held = true


func _on_swift_button_up() -> void:
	_is_swift_button_held = false
	swift_craft_hold_elapsed = 0.0
	_refresh_swift_fill()


func refresh_ui() -> void:
	_refresh_ui()


func _refresh_ui() -> void:
	if _overlay_layer == null:
		return

	if active_recipe != null:
		_guidebook_title_label.text = active_recipe.display_name
		_guidebook_intro_label.text = active_recipe.guidebook_summary

		for child: Node in _steps_container.get_children():
			child.queue_free()

		for idx: int in range(active_recipe.steps.size()):
			var step: HearthRecipeStep = active_recipe.steps[idx]
			var step_label: Label = Label.new()
			step_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			step_label.add_theme_font_size_override(&"font_size", 14)
			var prefix: String = "  "
			if is_ruined and idx == current_step_index:
				prefix = "[!] "
				step_label.add_theme_color_override(&"font_color", Color(0.56, 0.11, 0.11, 1.0))
			elif idx < current_step_index:
				prefix = "[ok] "
				step_label.add_theme_color_override(&"font_color", Color(0.18, 0.42, 0.28, 1.0))
			elif idx == current_step_index and not is_ruined:
				prefix = "> "
				step_label.add_theme_color_override(&"font_color", Color(0.59, 0.24, 0.11, 1.0))
			else:
				step_label.add_theme_color_override(&"font_color", Color(0.24, 0.18, 0.14, 1.0))
			step_label.text = "%s%s" % [prefix, step.instruction_line]
			_steps_container.add_child(step_label)

	var satchel_lines: Array[String] = []
	for ing_id: StringName in SHELF_ORDER:
		var ing_name: String = _get_ingredient_display_name(ing_id)
		var count: int = WorldState.get_item_count(ing_id)
		satchel_lines.append("%s: %d" % [ing_name, count])
		if _ingredient_buttons.has(ing_id):
			var ing_btn: Button = _ingredient_buttons[ing_id]
			ing_btn.text = "%s (%d)" % [ing_name, count]
			ing_btn.disabled = is_ruined or is_completed or count <= 0
	_satchel_label.text = "  |  ".join(satchel_lines)

	var mastered: bool = active_recipe != null and WorldState.is_recipe_mastered(active_recipe.recipe_id)
	_swift_button.disabled = not can_swift_craft()
	if not mastered:
		_swift_button.text = "Swift Craft (Master once by hand to unlock)"
	elif is_completed:
		_swift_button.text = "Cord Ready on Belt"
	else:
		_swift_button.text = "Hold 3 s · Swift Craft (Mastered)"

	_bellows_button.disabled = is_ruined or is_completed
	_whisper_label.text = "Old Mairi: \"%s\"" % last_whisper
	if is_ruined:
		_whisper_style.border_color = Color(0.77, 0.24, 0.17, 1.0)
	elif is_completed:
		_whisper_style.border_color = Color(0.33, 0.66, 0.45, 1.0)
	else:
		_whisper_style.border_color = Color(0.90, 0.62, 0.29, 1.0)

	_refresh_swift_fill()
	_refresh_pot_visuals()


func _refresh_swift_fill() -> void:
	if _swift_fill_rect == null or active_recipe == null:
		return
	var duration: float = active_recipe.swift_craft_duration_sec if active_recipe.swift_craft_duration_sec > 0.0 else 3.0
	var ratio: float = clampf(swift_craft_hold_elapsed / duration, 0.0, 1.0)
	_swift_fill_rect.anchor_right = ratio


func _refresh_pot_visuals() -> void:
	if _pot_canvas == null or _pot_cue_label == null:
		return

	_pot_canvas.pot_heat = pot_heat
	_pot_canvas.current_step = current_step_index
	_pot_canvas.is_ruined = is_ruined
	_pot_canvas.ruin_cause = ruin_cause
	_pot_canvas.is_completed = is_completed
	if active_recipe != null:
		_pot_canvas.sweet_min = active_recipe.sweet_spot_min_heat
		_pot_canvas.sweet_max = active_recipe.sweet_spot_max_heat
		_pot_canvas.scorch_threshold = active_recipe.scorch_heat_threshold
	_pot_canvas.queue_redraw()

	var visual_state: StringName = get_pot_visual_state()
	match visual_state:
		&"ruined":
			if ruin_cause == &"wrong_order":
				_pot_cue_label.text = "Wrong ingredient order! The wax curdled — scrub the pot to try again."
			elif ruin_cause == &"cold":
				_pot_cue_label.text = "Too cold! The mixture clumped and spoiled — scrub the pot to try again."
			else:
				_pot_cue_label.text = "Scorched! Charred dark smoke rises from the ruined pot — scrub to try again."
		&"completed":
			_pot_cue_label.text = "Golden wax seals cleanly onto the braided hemp cord."
		&"empty":
			_pot_cue_label.text = "Empty iron pot over calm peat embers — add Mutton Tallow first."
		&"overheating":
			_pot_cue_label.text = "Too hot! Dark smoke curling off the rim — stop pumping and let it cool!"
		&"sweet_spot":
			_pot_cue_label.text = "Warm golden honey shimmer & steady steam — ready for the next step!"
		_:
			var sweet_min: float = active_recipe.sweet_spot_min_heat if active_recipe != null else 52.0
			if pot_heat >= sweet_min - 18.0:
				_pot_cue_label.text = "Tallow is warming up — 1 more pump of the bellows (Space) to reach golden honey!"
			else:
				_pot_cue_label.text = "Cool pale tallow — pump the bellows (Space) to reach the golden honey glow."


func _setup_bellows_audio() -> void:
	if _bellows_player != null:
		return
	_bellows_player = AudioStreamPlayer.new()
	_bellows_player.name = "BellowsAudioPlayer"
	_bellows_player.bus = &"HearthWarmth" if AudioServer.get_bus_index(&"HearthWarmth") != -1 else &"Master"
	add_child(_bellows_player)

	var sample_rate: int = 22050
	var count: int = int(roundf(0.18 * float(sample_rate)))
	var data: PackedByteArray = PackedByteArray()
	data.resize(count * 2)
	var rng: RandomNumberGenerator = RandomNumberGenerator.new()
	rng.seed = 909
	var lp: float = 0.0
	for i: int in range(count):
		var t: float = float(i) / float(sample_rate)
		var env: float = minf(1.0, t / 0.02) * exp(-12.0 * t)
		var n: float = rng.randf_range(-1.0, 1.0)
		lp = lerpf(lp, n, 0.18)
		var sample_f: float = lp * env * 0.55
		data.encode_s16(i * 2, int(clampf(sample_f, -0.95, 0.95) * 32767.0))
	_bellows_wav = AudioStreamWAV.new()
	_bellows_wav.format = AudioStreamWAV.FORMAT_16_BITS
	_bellows_wav.mix_rate = sample_rate
	_bellows_wav.stereo = false
	_bellows_wav.data = data


func _play_bellows_whoosh() -> void:
	if _bellows_player == null or _bellows_wav == null or not is_inside_tree():
		return
	_bellows_player.stream = _bellows_wav
	_bellows_player.pitch_scale = clampf(0.85 + (pot_heat / 100.0) * 0.45, 0.85, 1.35)
	_bellows_player.volume_db = -10.0
	_bellows_player.play()
