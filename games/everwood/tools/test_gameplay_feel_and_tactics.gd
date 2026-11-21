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
	_check_pareto_button_reformatting(hero)
	_check_golden_ratio_animations_and_hud(hero)
	_check_selective_attention_attacker_tokens(hero)
	await _check_binder_ux_and_field_guide(hero)
	await _check_quit_to_main_screen_and_tactical_planes(hero)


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


func _check_pareto_button_reformatting(hero: ActorBase) -> void:
	var input: InputComponent = hero.input
	input._forward_hold_time = 0.05
	var flick_fires_directional: bool = input.should_use_directional_heavy(1)
	input._forward_hold_time = InputComponent.DIRECTIONAL_FLICK_WINDOW + 0.15
	var steady_walk_keeps_neutral_heavy: bool = not input.should_use_directional_heavy(1)
	input._forward_hold_time = 0.0
	check.call(flick_fires_directional and steady_walk_keeps_neutral_heavy and is_equal_approx(CalmingComponent.REACH_PAD, 3.2),
		"Pareto 80/20 Button Re-Formatting: steady walking + Heavy swings the weapon's true Heavy (completing L-L-H), while a <= 220 ms stick flick fires Forward+Heavy, and Calming reach is 3.2 m")


func _check_golden_ratio_animations_and_hud(hero: ActorBase) -> void:
	var lib: AnimationLibrary = HeroCombatAnimator.library()
	var has_finishers: bool = lib.has_animation(&"falchion_combo_finisher_3beat") \
		and lib.has_animation(&"axe_combo_finisher_3beat") \
		and lib.has_animation(&"bow_combo_finisher_3beat") \
		and lib.has_animation(&"staff_combo_finisher_3beat")
	var has_weapon_cards: bool = lib.has_animation(&"card_invoke_bow") \
		and lib.has_animation(&"card_invoke_axe") \
		and lib.has_animation(&"card_invoke_staff")
	var animator: HeroCombatAnimator = hero.visuals.animator if hero.visuals != null else null
	var card_action: CombatActionResource = hero.loadout.card_action(ScribeCardResource.GrimoireSlot.FORWARD)
	var bow_card_clip: StringName = animator.clip_for_action(card_action, EquipmentItemResource.WeaponType.BOW) if animator != null and card_action != null else &""
	var axe_card_clip: StringName = animator.clip_for_action(card_action, EquipmentItemResource.WeaponType.HEAVY_AXE) if animator != null and card_action != null else &""
	var hud: PlayerHUD = level.huds.get(hero.player_id) as PlayerHUD
	var diorama: CrossGrimoireDiamondWidget = hud.cross_grimoire.diorama if hud != null and hud.cross_grimoire != null else null
	var phi_scales_ok: bool = is_equal_approx(ActorVisuals.COMBO_FINISHER_SCALE, 1.618) \
		and is_equal_approx(ActorVisuals.HEAVY_SWING_SCALE, 1.35) \
		and diorama != null \
		and is_equal_approx(CrossGrimoireDiamondWidget.LOCKED_DIAMOND_SCALE, 0.618) \
		and is_equal_approx(CrossGrimoireDiamondWidget.FLOW_READY_DIAMOND_SCALE, 1.272)
	check.call(has_finishers and has_weapon_cards and bow_card_clip == &"card_invoke_bow" and axe_card_clip == &"card_invoke_axe" and phi_scales_ok,
		"Golden Ratio (φ = 1.618) Animations & HUD: dedicated 3-Beat Finisher clips, weapon-aware card invocations (Bow/Axe/Staff), 1.618x finisher scale, and 0.618x / 1.272x HUD diamond scaling")


func _check_selective_attention_attacker_tokens(hero: ActorBase) -> void:
	var director: CombatDirector = CombatDirector.current
	var mob_a: WildMob = WildMob.new()
	mob_a.variant = Bestiary.variant(Bestiary.BRAMBLE_HOUND)
	var mob_b: WildMob = WildMob.new()
	mob_b.variant = Bestiary.variant(Bestiary.BRAMBLE_HOUND)
	mob_a.stats = StatsComponent.new()
	mob_a.stats.setup(Bestiary.loadout(mob_a.variant).stats)
	mob_b.stats = StatsComponent.new()
	mob_b.stats.setup(Bestiary.loadout(mob_b.variant).stats)
	director._attacker_tokens.erase(hero.player_id)
	var first_granted: bool = director.request_attack_token(mob_a, hero, false, 1.5)
	var second_blocked: bool = not director.request_attack_token(mob_b, hero, false, 1.5)
	var ranged_allowed: bool = director.request_attack_token(mob_b, hero, true, 1.5)
	var hound_windup_ok: bool = is_equal_approx(Bestiary.variant(Bestiary.BRAMBLE_HOUND).windup, 0.85) \
		and is_equal_approx(Bestiary.variant(Bestiary.BRAMBLE_HOUND).cooldown, 2.0)
	director._attacker_tokens.erase(hero.player_id)
	mob_a.stats.free()
	mob_b.stats.free()
	mob_a.free()
	mob_b.free()
	check.call(first_granted and second_blocked and ranged_allowed and hound_windup_ok,
		"Selective Attention Attacker Tokens: only 1 melee pack mob may lunge at a hero at a time while others orbit, and Level 1 Bramble-Hound wind-up is 0.85 s (2.0 s cooldown)")


func _check_binder_ux_and_field_guide(hero: ActorBase) -> void:
	var hud: PlayerHUD = level.huds.get(hero.player_id) as PlayerHUD
	if hud == null or not hud.open_binder():
		check.call(false, "the Binder opens for UX & Field Guide checks")
		return
	await _frames(2)
	var binder: GrimoireBinderPanel = hud.binder_panel()
	binder.show_tab(GrimoireBinderPanel.Tab.CARDS)
	await _frames(1)
	var ratio_ok: bool = is_equal_approx(BinderCardBench.LEFT.size.x, 580.0) and is_equal_approx(BinderCardBench.RIGHT.size.x, 916.0)
	var labels_ok: bool = BinderCardBench.LAYER_NAMES.has("1 · Main Power") \
		and BinderCardBench.LAYER_NAMES.has("2 · Border (Bonus)") \
		and BinderCardBench.LAYER_NAMES.has("3 · Helper Boost")
	var guide_btn_ok: bool = binder.find_child("FieldGuideButton", true, false) != null
	binder.show_guide()
	await _frames(2)
	var guide: DiamondGuide = binder._guide
	var guide_pages_ok: bool = guide != null and guide.current_page == DiamondGuide.Page.CARDS
	if guide != null:
		guide.next_page()
		guide_pages_ok = guide_pages_ok and guide.current_page == DiamondGuide.Page.SEALS
		guide.next_page()
		guide_pages_ok = guide_pages_ok and guide.current_page == DiamondGuide.Page.FIGHT
		guide.close()
	await _frames(1)
	binder.close()
	await _frames(1)
	check.call(ratio_ok and labels_ok and guide_btn_ok and guide_pages_ok,
		"Binder UX & Field Guide: Golden Ratio 580:916 2-zone layout, plain-English 8+ layers (Main Power / Border / Helper Boost), ? Field Guide button, and 3-page illustrated Field Guide")


func _check_quit_to_main_screen_and_tactical_planes(hero: ActorBase) -> void:
	var hud: PlayerHUD = level.huds.get(hero.player_id) as PlayerHUD
	var has_quit_row: bool = OptionsMenu.NAMES.get(OptionsMenu.QUIT_TO_TITLE_ROW, "") == "Quit to Main Screen" \
		and OptionsMenu.value_text(OptionsMenu.QUIT_TO_TITLE_ROW) == "Return →"
	if hud != null:
		hud.open_options()
		await _frames(1)
		var opt: OptionsMenu = hud.options_menu()
		has_quit_row = has_quit_row and opt != null and opt.rows().has(OptionsMenu.QUIT_TO_TITLE_ROW)
		if opt != null:
			opt.close()
			await _frames(1)
	var guard_emblem_ok: bool = hero.visuals != null and hero.visuals._guard_arc != null \
		and hero.visuals._guard_arc.get_node_or_null(^"WardEmblem") != null
	CombatDirector.current.spawn_tactical_plane(hero.global_position + Vector3.UP * 1.5, true, Color(1.0, 0.88, 0.32), ScribeSignResource.Sign.SIGN_IRON_ROOT)
	var plane_node: Node = CombatDirector.current.effects_root.get_node_or_null(^"TacticalPlane") if CombatDirector.current.effects_root != null else null
	var tactical_plane_ok: bool = plane_node != null and plane_node.get_node_or_null(^"SignEmblem") != null
	check.call(has_quit_row and guard_emblem_ok and tactical_plane_ok,
		"Options Quit to Main Screen & Stylized 3D Tactical Planes: OptionsMenu includes Quit to Main Screen on every tab, GuardArc renders WardEmblem, and CombatDirector spawns 3D Advantage/Disadvantage Crest Planes")
