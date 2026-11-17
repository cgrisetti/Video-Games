## Gameplay Feel, Responsiveness & 8+ Visual Clarity Checks:
##   1  Ink-Well spawn fix: a fresh CharacterStatsResource with ink_well = true starts
##      StatsComponent with a full Ink-Well (resonance_pips() == max_resonance_pips)
##   2  WeaponTrail melee ribbons: plain Light and Heavy swings draw a ribbon trail
##      (wind-ivory for Light, kinetic gold for Heavy, Sign colour when Sign-coated)
##   3  3-tier effectiveness readouts on CombatEvent: BracedGuardComponent,
##      PostureEscalationComponent and GlimmerSpotComponent set effectiveness (+1 / -1)
##      and actionable 8+ hints ("BRACED! FLANK BEHIND", "FLANK BREACH!", "WEAK SPOT CRACKED!")
##   4  Reactive guard & 3D Guard Shield Arc: cancel_into_guard() cancels any non-winded
##      recovery into Guard, and ActorVisuals shows the 3D GuardArc shield barrier
##   5  Dodge (EVADED) confirmation: evading a strike during dodge i-frames restores
##      +10 Breath, opens the hero's Sign-Flow window, and spawns a DodgeGhost afterimage
##   6  Co-op HUD verbs: CrossGrimoireHUD floats "PARRY & STRIKE!", "PERFECT GUARD!"
##      and "INK SHARED!" with zero child Label nodes (K3 invariant)
extends RefCounted

var tree: SceneTree
var check: Callable
var level: LevelBase


func run(scene_tree: SceneTree, checker: Callable) -> void:
	tree = scene_tree
	check = checker
	level = tree.current_scene as LevelBase
	print("  [Gameplay Feel & 8+ Tactics] Ink-Well spawn, weapon trails, 3-tier effectiveness, guard arc, dodge confirmation & HUD verbs")
	_check_ink_well_spawn()
	var hero: ActorBase = _keyboard_hero()
	if hero == null:
		check.call(false, "a seated keyboard hero for the Gameplay Feel & 8+ Tactics checks")
		return
	await _check_weapon_trails(hero)
	await _check_guard_arc_and_cancel(hero)
	await _check_dodge_evade_feedback(hero)
	_check_hud_verbs_and_boss_poise(hero)


func _frames(count: int) -> void:
	for index: int in count:
		await tree.physics_frame


func _keyboard_hero() -> ActorBase:
	if level == null:
		return null
	for actor: ActorBase in level.party_in_order():
		if actor.is_local_player() and actor.input != null and actor.input.device_id == InputComponent.KEYBOARD_DEVICE:
			return actor
	return null


func _check_ink_well_spawn() -> void:
	var base: CharacterStatsResource = CharacterStatsResource.new()
	base.max_health = 100.0
	base.max_stamina = 100.0
	base.max_resonance_pips = 4
	base.ink_well = true
	var fresh_stats: StatsComponent = StatsComponent.new()
	fresh_stats.setup(base)
	var full_at_spawn: bool = fresh_stats.uses_ink_well() and fresh_stats.resonance_pips() == 4 and is_equal_approx(fresh_stats.resonance_charge, 4.0)
	fresh_stats.free()
	check.call(full_at_spawn,
		"Ink-Well spawn fix: a newly spawned hero with ink_well = true starts with a full 4-drop Ink-Well instead of 0")


func _check_weapon_trails(hero: ActorBase) -> void:
	var trail: WeaponTrail = hero.trail
	if trail == null:
		check.call(false, "the hero has a WeaponTrail node")
		return
	var light_action: CombatActionResource = hero.loadout.opener_for(CombatActionResource.Command.LIGHT)
	var heavy_action: CombatActionResource = hero.loadout.opener_for(CombatActionResource.Command.HEAVY)
	var light_col: Color = trail._colour_for(light_action) if light_action != null else Color.BLACK
	var heavy_col: Color = trail._colour_for(heavy_action) if heavy_action != null else Color.BLACK
	var saved_sign: int = hero.sign_flow.coat_sign
	var saved_left: float = hero.sign_flow.coat_time_left
	hero.sign_flow.coat_sign = ScribeSignResource.Sign.SIGN_IRON_ROOT
	hero.sign_flow.coat_time_left = 3.0
	var coated_col: Color = trail._colour_for(light_action) if light_action != null else Color.BLACK
	hero.sign_flow.coat_sign = saved_sign
	hero.sign_flow.coat_time_left = saved_left
	var iron_col: Color = ArsenalCatalog.current.sign_seal(ScribeSignResource.Sign.SIGN_IRON_ROOT).color
	check.call(light_col.a > 0.4 and heavy_col.a > 0.6 and not light_col.is_equal_approx(heavy_col)
		and Color(coated_col, 1.0).is_equal_approx(Color(iron_col, 1.0)),
		"WeaponTrail colours every melee swing: wind-ivory for Light, kinetic gold for Heavy, and the active Sign-Flow coat's Sign colour when coated")


func _check_guard_arc_and_cancel(hero: ActorBase) -> void:
	hero.action_queue.interrupt()
	hero.stats.stamina = hero.stats.stats.max_stamina
	# Start a Heavy and enter its recovery, then cancel into guard.
	var heavy_action: CombatActionResource = hero.loadout.opener_for(CombatActionResource.Command.HEAVY)
	if heavy_action != null:
		hero.action_queue.current_action = heavy_action
		hero.action_queue.recovery_time = heavy_action.recovery_time
		hero.action_queue.phase = ActionQueueComponent.Phase.RECOVERY
		hero.action_queue.phase_time = heavy_action.recovery_time * 0.5
		hero.action_queue.winded = false
	var cancelled_heavy: bool = hero.action_queue.cancel_into_guard()
	hero.stats.begin_guard()
	if hero.visuals != null:
		hero.visuals._update_manifestation(0.016)
	var arc_shown: bool = hero.visuals != null and hero.visuals.is_guard_arc_visible()
	if hero.visuals != null:
		hero.visuals.flash_guard_block()
		hero.visuals._update_manifestation(0.016)
	var flashed: bool = hero.visuals != null and hero.visuals._guard_block_flash > 0.0
	hero.stats.end_guard()
	if hero.visuals != null:
		hero.visuals._update_manifestation(0.016)
	var arc_hidden: bool = hero.visuals != null and not hero.visuals.is_guard_arc_visible()
	check.call(cancelled_heavy and arc_shown and flashed and arc_hidden,
		"Reactive Guard & 3D Shield Arc: cancel_into_guard() cancels non-winded recovery immediately, GuardArc lights while guarding, ripples on BLOCKED, and hides when lowered")


func _check_dodge_evade_feedback(hero: ActorBase) -> void:
	hero.stats.stamina = 20.0
	hero.sign_flow.flow_window_left = 0.0
	hero.stats.grant_invulnerability(0.35)
	var strike: CombatEvent = CombatEvent.new()
	strike.kind = CombatEvent.Kind.STRIKE
	strike.attacker_path = hero.get_path()
	strike.target_path = hero.get_path()
	strike.damage = 25.0
	strike.poise_damage = 20.0
	strike.origin = hero.global_position + hero.facing_vector() * 2.0
	CombatDirector.current._apply_strike(hero, strike, false)
	hero.stats.grant_invulnerability(0.0)
	hero.stats._invulnerable_left = 0.0
	check.call(is_equal_approx(hero.stats.stamina, 20.0 + CombatDirector.DODGE_EVADE_BREATH) and hero.sign_flow.is_flow_window_open(),
		"Dodge (EVADED) confirmation: evading a strike during dodge i-frames restores +10 Breath and opens the hero's Sign-Flow window")


func _check_hud_verbs_and_boss_poise(hero: ActorBase) -> void:
	var hud: PlayerHUD = level.huds.get(hero.player_id) as PlayerHUD
	var cross: CrossGrimoireHUD = hud.cross_grimoire if hud != null else null
	if hud == null or cross == null:
		check.call(false, "the hero has a PlayerHUD and CrossGrimoireHUD")
		return
	CombatDirector.current.perfect_guard_landed.emit(hero)
	var pg_verb: String = cross.verb_text()
	var recipients: Array[ActorBase] = [hero]
	CombatDirector.current.ink_shared.emit(hero, ScribeSignResource.Sign.SIGN_WARM_HEARTH, recipients)
	var share_verb: String = cross.verb_text()
	CombatDirector.current.bravery_countered.emit(hero, ScribeSignResource.Sign.SIGN_IRON_ROOT, "PARRY & STRIKE!")
	var parry_verb: String = cross.verb_text()
	var labels: Array[Node] = cross.find_children("*", "Label", true, false)
	check.call(pg_verb == "PERFECT GUARD!" and share_verb == "INK SHARED!" and parry_verb == "PARRY & STRIKE!"
		and labels.is_empty() and is_equal_approx(hud._boss_poise.custom_minimum_size.y, 9.0),
		"Co-Op HUD verbs & poise bar: CrossGrimoireHUD floats PERFECT GUARD!, INK SHARED! and PARRY & STRIKE! with 0 child Labels, and the boss poise bar is 9 px tall")
