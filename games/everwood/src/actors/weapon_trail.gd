## The ribbon a melee weapon draws through a Sign-wreathed strike: a Scribe
## Card swung through a sword or an axe (05 GDD §4.3). While the strike is
## live it samples the weapon's base and tip each frame (a sculpted hero's
## weapon, swung by its animation, gives its own TrailBase and TrailTip; a
## part-built prop is swept through an arc), drawing the last few samples as a fading strip in the card's Sign
## colour (gold for a Gilded Leaf copy). It reads the actor's synced current
## action, so every peer draws it.
class_name WeaponTrail
extends MeshInstance3D

const SAMPLE_LIFETIME: float = 0.2
const MAX_SAMPLES: int = 24
## The swing sweeps the weapon this far (radians), right to left, in SWING_TIME.
const SWING_ARC: float = 2.0
const SWING_TIME: float = 0.18
const TRAIL_ALPHA: float = 0.85
const SHINY_COLOR: Color = Color(1.0, 0.84, 0.3)
const HEAVY_TRAIL_COLOR: Color = Color(1.0, 0.9, 0.62)
const LIGHT_TRAIL_COLOR: Color = Color(0.96, 0.93, 0.84)

var actor: ActorBase
## The weapon's current sweep angle; the actor turns its weapon prop to match.
var swing_angle: float = 0.0

var _bases: Array[Vector3] = []
var _tips: Array[Vector3] = []
var _ages: Array[float] = []
var _mesh: ImmediateMesh
var _material: StandardMaterial3D
var _swing_time: float = -1.0
var _colour: Color = Color.WHITE
## A Pocket-Pull's ink, held on the ribbon while its coat lasts.
var _ink_override: Color = Color.TRANSPARENT
var _ink_override_left: float = 0.0


func setup(owner_actor: ActorBase) -> void:
	actor = owner_actor
	name = "WeaponTrail"


func _ready() -> void:
	top_level = true
	global_transform = Transform3D.IDENTITY
	_mesh = ImmediateMesh.new()
	mesh = _mesh
	_material = StandardMaterial3D.new()
	_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_material.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	_material.cull_mode = BaseMaterial3D.CULL_DISABLED
	_material.vertex_color_use_as_albedo = true
	cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF


func is_swinging() -> bool:
	return _swing_time >= 0.0


## The colour of the current (or last) ribbon.
func colour() -> Color:
	return _colour


## A Pocket-Pull's coat (the Seal-and-Tuck Grimoire): the ribbon draws in the seal's ink for `seconds`.
func set_ink_override(color: Color, seconds: float) -> void:
	_ink_override = color
	_ink_override_left = maxf(0.0, seconds)


## The ink the ribbon is held to right now (TRANSPARENT when it draws its own colours).
func ink_override() -> Color:
	return _ink_override if _ink_override_left > 0.0 else Color.TRANSPARENT


func _process(delta: float) -> void:
	_ink_override_left = maxf(0.0, _ink_override_left - delta)
	var weapon: EquipmentItemResource = actor.loadout.weapon
	var action: CombatActionResource = actor.current_action()
	var is_melee_strike: bool = action != null and (action.trail or (action.effect == CombatActionResource.Effect.STRIKE and not action.is_projectile()))
	var live: bool = weapon != null and is_melee_strike and actor.current_phase() == ActionQueueComponent.Phase.ACTIVE
	if not live:
		_swing_time = -1.0
		swing_angle = 0.0
	else:
		if _swing_time < 0.0:
			_swing_time = 0.0
			_colour = _colour_for(action)
		_swing_time += delta
		swing_angle = lerpf(SWING_ARC * 0.5, -SWING_ARC * 0.5, clampf(_swing_time / SWING_TIME, 0.0, 1.0))
	var had_samples: bool = not _ages.is_empty()
	for index: int in range(_ages.size() - 1, -1, -1):
		_ages[index] += delta
		if _ages[index] > SAMPLE_LIFETIME:
			_bases.remove_at(index)
			_tips.remove_at(index)
			_ages.remove_at(index)
	if live:
		# A sculpted hero's weapon swings in its hand: sample its own base and tip.
		var points: PackedVector3Array = actor.visuals.trail_points() if actor.visuals != null else PackedVector3Array()
		if points.size() == 2:
			_bases.append(points[0])
			_tips.append(points[1])
		else:
			var turn: Basis = Basis(Vector3.UP, swing_angle)
			var frame: Transform3D = actor.global_transform
			_bases.append(frame * (turn * weapon.trail_base))
			_tips.append(frame * (turn * weapon.trail_tip))
		_ages.append(0.0)
		while _ages.size() > MAX_SAMPLES:
			_bases.remove_at(0)
			_tips.remove_at(0)
			_ages.remove_at(0)
	if had_samples or not _ages.is_empty():
		_rebuild()


func _rebuild() -> void:
	_mesh.clear_surfaces()
	if _ages.size() < 2:
		return
	_mesh.surface_begin(Mesh.PRIMITIVE_TRIANGLE_STRIP, _material)
	for index: int in _ages.size():
		var shade: Color = Color(_colour, _colour.a * (1.0 - _ages[index] / SAMPLE_LIFETIME))
		_mesh.surface_set_color(shade)
		_mesh.surface_add_vertex(_bases[index])
		_mesh.surface_set_color(shade)
		_mesh.surface_add_vertex(_tips[index])
	_mesh.surface_end()


func _colour_for(action: CombatActionResource) -> Color:
	if _ink_override_left > 0.0:
		return Color(_ink_override, TRAIL_ALPHA)
	var kit: EquipmentLoadoutResource = actor.loadout.kit
	if action.grimoire_slot >= 0 and kit != null and kit.lead_variant(action.grimoire_slot) == ScribeCardResource.CardVariant.GILDED_LEAF:
		return Color(SHINY_COLOR, TRAIL_ALPHA)
	if action.scribe_sign != ScribeSignResource.Sign.NONE:
		return Color(ArsenalCatalog.current.sign_seal(action.scribe_sign).color, TRAIL_ALPHA)
	if actor.sign_flow != null and actor.sign_flow.coat_time_left > 0.0 and actor.sign_flow.coat_sign != ScribeSignResource.Sign.NONE:
		return Color(ArsenalCatalog.current.sign_seal(actor.sign_flow.coat_sign).color, TRAIL_ALPHA)
	if action.is_heavy_family() or action.uninked:
		return Color(HEAVY_TRAIL_COLOR, TRAIL_ALPHA * 0.85)
	return Color(LIGHT_TRAIL_COLOR, TRAIL_ALPHA * 0.65)
