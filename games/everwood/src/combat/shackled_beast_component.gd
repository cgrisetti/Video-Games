## Shackled Beast combat state machine, deflection rules, Flow-Link
## Maker-Seal re-stamping, and Un-Boggarting stewardship outcomes.
class_name ShackledBeastComponent
extends Node

signal state_changed(new_state: BeastState)
signal deflected(event: CombatEvent)
signal guard_shattered(counter_sign: int, posture_damage: float)
signal glimmer_expired
signal unboggart_released(mode: StringName, chimes: int)

enum BeastState {
	STATE_HOSTILE,
	STATE_GUARD_ARMORED,
	STATE_CHALLENGE_ROAR,
	STATE_GLIMMER_EXPOSED,
	STATE_UNBOGGART_RELEASE,
}

const FRAMES_PER_SECOND: float = 60.0
const CLANK_COLOR: Color = Color(0.55, 0.55, 0.58)
const FROST_SPUR_SLOW: float = 0.35
const FROST_SPUR_SECONDS: float = 2.0
const STEWARD_FOLLOW_DISTANCE_M: float = 3.2
const STEWARD_FOLLOW_SPEED: float = 3.8
const HAWK_ORBIT_SPEED: float = 1.6

var actor: ActorBase
var resource: ShackledBeastResource
var encounter: BossEncounterResource
var state: BeastState = BeastState.STATE_GUARD_ARMORED
var glimmer_timer: float = 0.0
var roar_timer: float = 0.0
var last_posture_damage: float = 0.0
var last_damage_multiplier: float = 1.0
var chimes_awarded: int = 0
var seal_upright: bool = false
var stewardship_active: bool = false
var stewardship_timer: float = 0.0
var steward_outcome_node: Node3D
var airborne_altitude: float = 0.0
var is_diving: bool = false

var _roared_this_fight: bool = false
var _hazard_tick: float = 0.0
var _release_age: float = 0.0
var _steward_anchor: Vector3 = Vector3.ZERO


func setup(owner_actor: ActorBase, beast_resource: ShackledBeastResource, encounter_resource: BossEncounterResource = null) -> void:
	actor = owner_actor
	resource = beast_resource
	encounter = encounter_resource
	name = "ShackledBeastComponent"
	state = BeastState.STATE_GUARD_ARMORED
	if resource != null and resource.archetype == ShackledBeastResource.BeastArchetype.CRAG_HAWK:
		airborne_altitude = resource.dive_orbit_altitude_m


func _ready() -> void:
	add_to_group(&"shackled_beasts")
	if actor != null and actor.stats != null and not actor.stats.downed.is_connected(_on_actor_downed):
		actor.stats.downed.connect(_on_actor_downed)


func _exit_tree() -> void:
	if is_instance_valid(steward_outcome_node) and steward_outcome_node.get_parent() != actor:
		steward_outcome_node.queue_free()


func _physics_process(delta: float) -> void:
	if actor == null or resource == null:
		return
	if state == BeastState.STATE_UNBOGGART_RELEASE:
		_tick_stewardship(delta)
		return
	if state == BeastState.STATE_GLIMMER_EXPOSED:
		glimmer_timer = maxf(0.0, glimmer_timer - delta)
		if glimmer_timer <= 0.0:
			_close_glimmer_window()
		return
	if state == BeastState.STATE_CHALLENGE_ROAR:
		roar_timer = maxf(0.0, roar_timer - delta)
		if roar_timer <= 0.0:
			_set_state(BeastState.STATE_GUARD_ARMORED)
		return
	if actor.is_engaged() and not _roared_this_fight and resource.challenge_roar_frames > 0:
		_roared_this_fight = true
		roar_timer = float(resource.challenge_roar_frames) / FRAMES_PER_SECOND
		_set_state(BeastState.STATE_CHALLENGE_ROAR)
		AudioCues.play(&"bell", 0.35, -4.0)
		if CombatDirector.current != null:
			CombatDirector.current.announce(actor.global_position + Vector3.UP * (actor.body_height() + 0.8),
				"CHALLENGE ROAR!", ShackledBeastResource.sign_color(resource.native_sign))
		return
	if actor.is_engaged():
		_tick_threat_mechanic(delta)


## True once this beast has been un-boggarted into peaceful release/stewardship.
func is_released() -> bool:
	return state == BeastState.STATE_UNBOGGART_RELEASE


## True while roaring (holding blows through the 45-frame Challenge Roar).
func is_roaring() -> bool:
	return state == BeastState.STATE_CHALLENGE_ROAR and roar_timer > 0.0


## Judges an incoming strike against shackle armor, counter Sign, and Flow-Link re-stamping.
func filter_strike(event: CombatEvent) -> bool:
	if resource == null or event == null or event.unavoidable or state == BeastState.STATE_UNBOGGART_RELEASE:
		return false
	var applied_sign: int = event.counter_sign()
	if resource.archetype == ShackledBeastResource.BeastArchetype.CRAG_HAWK and airborne_altitude > 4.8 \
			and not is_diving and applied_sign != resource.counter_sign and event.reach < 5.0:
		event.damage = 0.0
		event.poise_damage = 0.0
		event.effectiveness = -1
		event.effectiveness_hint = "TOO HIGH! USE RIME-GALE"
		return false

	if state == BeastState.STATE_GLIMMER_EXPOSED and glimmer_timer > 0.0:
		if _is_strike_in_flow_link_window(event):
			_trigger_unboggart_release(event)
			return true
		return false

	if applied_sign == resource.counter_sign or event.cracks_lock:
		_shatter_guard_armor(event, applied_sign)
		return true

	if state == BeastState.STATE_GUARD_ARMORED:
		_deflect_uninked_strike(event)
		return false
	return false


## Alias for filter_strike when callers invoke take_hit directly.
func take_hit(event: CombatEvent) -> bool:
	return filter_strike(event)


## Directly exposes the counter-Sign state for deterministic visual/UI audits.
func force_glimmer_exposed(duration_sec: float = -1.0) -> void:
	if resource == null:
		return
	glimmer_timer = duration_sec if duration_sec > 0.0 else resource.glimmer_duration_sec
	_set_state(BeastState.STATE_GLIMMER_EXPOSED)
	if actor != null and actor.visuals != null:
		actor.visuals.set_shackle_glimmer(true, resource.counter_sign)


## True if any un-boggarted Highland-Stag within 6.0 m shields `ally` from zone hazards.
static func is_protected_by_sanctuary_aura(ally: ActorBase) -> bool:
	if ally == null or not ally.is_inside_tree() or ally.get_tree() == null:
		return false
	for node: Node in ally.get_tree().get_nodes_in_group(&"shackled_beasts"):
		var beast: ShackledBeastComponent = node as ShackledBeastComponent
		if beast == null or not beast.stewardship_active or beast.resource == null:
			continue
		if beast.resource.archetype != ShackledBeastResource.BeastArchetype.HIGHLAND_STAG:
			continue
		if beast.actor != null and beast.actor.global_position.distance_to(ally.global_position) <= beast.resource.sanctuary_aura_radius_m:
			return true
	return false


func _deflect_uninked_strike(event: CombatEvent) -> void:
	event.damage *= resource.uninked_physical_deflection_mult
	last_damage_multiplier = resource.uninked_physical_deflection_mult
	if resource.archetype == ShackledBeastResource.BeastArchetype.BRAMBLE_BADGER:
		event.poise_damage = 0.0
	event.effectiveness = -1
	event.effectiveness_hint = "ARMORED! USE COUNTER INK"
	if actor != null:
		AudioCues.play_at(&"sfx_iron_clang", actor.global_position, 1.0, -2.0)
		if actor.visuals != null:
			actor.visuals.spawn_deflection_sparks(actor.global_position + Vector3.UP * (actor.body_height() * 0.65))
		if CombatDirector.current != null:
			CombatDirector.current.show_cue(actor, CLANK_COLOR, &"sfx_iron_clang")
	deflected.emit(event)


func _shatter_guard_armor(event: CombatEvent, applied_sign: int) -> void:
	var posture_dmg: float = resource.bravery_counter_poise_damage
	event.poise_damage = posture_dmg
	last_posture_damage = posture_dmg
	last_damage_multiplier = 1.0
	event.effectiveness = 1
	event.effectiveness_hint = "SHACKLE SHATTERED!"
	event.stun_seconds = maxf(event.stun_seconds, 2.5)
	if resource.archetype == ShackledBeastResource.BeastArchetype.CRAG_HAWK:
		airborne_altitude = 0.0
		is_diving = false
	glimmer_timer = resource.glimmer_duration_sec
	_set_state(BeastState.STATE_GLIMMER_EXPOSED)
	if actor != null and actor.visuals != null:
		actor.visuals.set_shackle_glimmer(true, resource.counter_sign)
	if CombatDirector.current != null and actor != null:
		var use_sign: int = applied_sign if applied_sign != ScribeSignResource.Sign.NONE else resource.counter_sign
		CombatDirector.current.bravery_counter(actor, event, use_sign, encounter, "SHACKLE SHATTERED")
	guard_shattered.emit(applied_sign, posture_dmg)


func _trigger_unboggart_release(event: CombatEvent) -> void:
	glimmer_timer = 0.0
	seal_upright = true
	event.damage = 0.0
	event.poise_damage = 0.0
	event.stun_seconds = 0.0
	event.effectiveness = 1
	event.effectiveness_hint = "SEAL UPRIGHT!"
	_set_state(BeastState.STATE_UNBOGGART_RELEASE)
	if actor != null:
		actor.collision_layer = 0
		if actor.hurtbox != null:
			actor.hurtbox.collision_layer = 0
		if actor is WildMob:
			(actor as WildMob).engaged = false
		if actor.spectrum != null:
			actor.spectrum.is_maker_seal_upright = true
			actor.spectrum._resolved = true
		if actor.visuals != null:
			actor.visuals.play_shackle_restamp()
			actor.visuals.shatter_shackle()
		_steward_anchor = actor.global_position
	var payout: int = resource.reward_chimes
	if PartyProgress.current != null and payout > 0:
		PartyProgress.current.award_chimes(payout)
		chimes_awarded += payout
	_activate_stewardship_outcome()
	if CombatDirector.current != null and actor != null:
		var seal_col: Color = ShackledBeastResource.sign_color(resource.counter_sign)
		CombatDirector.current.announce(actor.global_position + Vector3.UP * (actor.body_height() + 0.8),
			"UN-BOGGARTED!  +%d CHIMES" % payout, seal_col, &"chime")
	unboggart_released.emit(resource.unboggart_release_mode, payout)


func _close_glimmer_window() -> void:
	glimmer_timer = 0.0
	_set_state(BeastState.STATE_GUARD_ARMORED)
	if actor != null and actor.visuals != null:
		actor.visuals.set_shackle_glimmer(false)
	glimmer_expired.emit()


func _is_strike_in_flow_link_window(event: CombatEvent) -> bool:
	if event.in_flow_link_window:
		return true
	if event.flow_checked_at_report:
		return false
	var attacker: ActorBase = _resolve_attacker(event)
	if attacker == null:
		return false
	if attacker.seal != null and attacker.seal.is_flow_window_open():
		return true
	if attacker.sign_flow != null and attacker.sign_flow.is_flow_window_open():
		return true
	if attacker.action_queue != null and (attacker.action_queue.flowed_into_current or attacker.action_queue.is_flow_link_window()):
		return true
	return false


func _resolve_attacker(event: CombatEvent) -> ActorBase:
	if actor != null and not event.attacker_path.is_empty():
		var found: ActorBase = actor.get_node_or_null(event.attacker_path) as ActorBase
		if found != null:
			return found
	if CombatDirector.current != null and event.attacker_player_id != &"":
		return CombatDirector.current.get_actor(event.attacker_player_id)
	return null


func _activate_stewardship_outcome() -> void:
	stewardship_active = true
	stewardship_timer = resource.steward_duration_sec
	_release_age = 0.0
	if actor == null:
		return
	var holder: Node = actor.get_parent()
	match resource.archetype:
		ShackledBeastResource.BeastArchetype.FURROW_WOLF:
			if holder != null:
				steward_outcome_node = _build_steward_marker("BuriedTruffleCache", Color("#E8B64A"), Vector3(0.45, 0.3, 0.45))
				holder.add_child(steward_outcome_node)
				steward_outcome_node.global_position = actor.global_position + Vector3(1.8, 0.15, 1.2)
		ShackledBeastResource.BeastArchetype.BRAMBLE_BADGER:
			if holder != null:
				steward_outcome_node = _build_steward_marker("MossJadeBulbs", Color("#4BC4E5"), Vector3(0.4, 0.28, 0.4))
				holder.add_child(steward_outcome_node)
				steward_outcome_node.global_position = actor.global_position + Vector3(-1.4, 0.14, 1.0)
			if actor.is_inside_tree() and actor.get_tree() != null:
				for briar: Node in actor.get_tree().get_nodes_in_group(&"blackberry_briars"):
					var briar_3d: Node3D = briar as Node3D
					if briar_3d != null and briar_3d.global_position.distance_to(actor.global_position) <= 12.0:
						briar_3d.visible = false
		ShackledBeastResource.BeastArchetype.CRAG_HAWK:
			if PartyProgress.current != null:
				PartyProgress.current.reveal_quadrant(resource.zone_id)
			airborne_altitude = 6.5
		ShackledBeastResource.BeastArchetype.HIGHLAND_STAG:
			steward_outcome_node = _build_sanctuary_aura_ring(resource.sanctuary_aura_radius_m)
			actor.add_child(steward_outcome_node)


func _tick_stewardship(delta: float) -> void:
	_release_age += delta
	if stewardship_timer > 0.0:
		stewardship_timer = maxf(0.0, stewardship_timer - delta)
	if actor == null:
		return
	match resource.archetype:
		ShackledBeastResource.BeastArchetype.HIGHLAND_STAG:
			_follow_nearest_ally(delta, STEWARD_FOLLOW_DISTANCE_M)
		ShackledBeastResource.BeastArchetype.CRAG_HAWK:
			if actor.visual != null:
				actor.visual.position.y = move_toward(actor.visual.position.y, airborne_altitude, delta * 3.5)
				actor.visual.position.x = cos(_release_age * HAWK_ORBIT_SPEED) * 1.4
				actor.visual.position.z = sin(_release_age * HAWK_ORBIT_SPEED) * 1.4
		ShackledBeastResource.BeastArchetype.FURROW_WOLF:
			if actor.visual != null and _release_age < 2.2:
				actor.visual.position.y = absf(sin(_release_age * 8.0)) * 0.25
		ShackledBeastResource.BeastArchetype.BRAMBLE_BADGER:
			if actor.visual != null and _release_age < 2.0:
				actor.visual.position.z = -_release_age * 0.6


func _follow_nearest_ally(delta: float, keep_dist: float) -> void:
	if CombatDirector.current == null or not actor.is_multiplayer_authority():
		return
	var nearest: ActorBase = null
	var best_d: float = INF
	for member: ActorBase in CombatDirector.current.alive_party():
		var d: float = member.global_position.distance_to(actor.global_position)
		if d < best_d:
			best_d = d
			nearest = member
	if nearest != null and best_d > keep_dist:
		var step: Vector3 = (nearest.global_position - actor.global_position)
		step.y = 0.0
		if step.length() > 0.05:
			actor.global_position += step.normalized() * minf(best_d - keep_dist, STEWARD_FOLLOW_SPEED * delta)
			actor.turn_toward(step, 5.0 * delta)


func _tick_threat_mechanic(delta: float) -> void:
	if CombatDirector.current == null:
		return
	_hazard_tick += delta
	if resource.archetype == ShackledBeastResource.BeastArchetype.CRAG_HAWK:
		var diving_now: bool = actor.action_queue != null and actor.action_queue.is_busy()
		is_diving = diving_now
		var wanted_y: float = 0.2 if diving_now else resource.dive_orbit_altitude_m
		airborne_altitude = move_toward(airborne_altitude, wanted_y, delta * 6.0)
		if actor.visual != null:
			actor.visual.position.y = airborne_altitude
	if _hazard_tick < 1.0:
		return
	_hazard_tick -= 1.0
	if state != BeastState.STATE_GUARD_ARMORED:
		return
	if resource.archetype == ShackledBeastResource.BeastArchetype.HIGHLAND_STAG:
		for member: ActorBase in CombatDirector.current.alive_party():
			if is_protected_by_sanctuary_aura(member):
				continue
			if member.global_position.distance_to(actor.global_position) <= 3.0 and member.is_multiplayer_authority():
				member.stats.take_damage(3.0)
	elif resource.archetype == ShackledBeastResource.BeastArchetype.BRAMBLE_BADGER:
		for member: ActorBase in CombatDirector.current.alive_party():
			if is_protected_by_sanctuary_aura(member):
				continue
			if member.global_position.distance_to(actor.global_position) <= 2.8 and member.is_multiplayer_authority():
				member.apply_slow(FROST_SPUR_SLOW, FROST_SPUR_SECONDS)


func _build_steward_marker(node_name: String, tint: Color, dims: Vector3) -> Node3D:
	var root_node: Node3D = Node3D.new()
	root_node.name = node_name
	var mat: StandardMaterial3D = StorybookMaterial.glowing(tint, 1.8)
	root_node.add_child(ShapeKit.no_shadow(ShapeKit.box("CachePrism", dims, Vector3.ZERO, mat)))
	return root_node


func _build_sanctuary_aura_ring(radius_m: float) -> Node3D:
	var ring_root: Node3D = Node3D.new()
	ring_root.name = "StewardSanctuaryAura"
	var mat: StandardMaterial3D = StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.albedo_color = Color(0.95, 0.78, 0.35, 0.35)
	mat.emission_enabled = true
	mat.emission = Color(0.95, 0.78, 0.35)
	mat.emission_energy_multiplier = 1.6
	var torus: TorusMesh = TorusMesh.new()
	torus.inner_radius = maxf(0.5, radius_m - 0.14)
	torus.outer_radius = radius_m
	torus.rings = 32
	torus.material = mat
	var mesh_node: MeshInstance3D = MeshInstance3D.new()
	mesh_node.name = "AuraRing"
	mesh_node.mesh = torus
	mesh_node.position = Vector3(0.0, 0.08, 0.0)
	mesh_node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ring_root.add_child(mesh_node)
	return ring_root


func _on_actor_downed() -> void:
	# Non-violent resolution: beating a Shackled Beast never calls queue_free().
	if state == BeastState.STATE_UNBOGGART_RELEASE or resource == null:
		return
	_set_state(BeastState.STATE_UNBOGGART_RELEASE)
	if actor != null:
		actor.collision_layer = 0
		if actor.hurtbox != null:
			actor.hurtbox.collision_layer = 0
		if actor is WildMob:
			(actor as WildMob).engaged = false
		if actor.visuals != null:
			actor.visuals.shatter_shackle()
		if actor.spectrum != null:
			actor.spectrum._resolved = true
	unboggart_released.emit(&"NON_VIOLENT_ESCAPE", 0)


func _set_state(next_state: BeastState) -> void:
	if state == next_state:
		return
	state = next_state
	state_changed.emit(next_state)
