## Gate 3: 4-Player Split-Screen Readability & Visual Audit for Shackled Beasts.
## Run:
##   godot --headless --path . --fixed-fps 60 -s tools/visual_audit.gd --screenshot
extends SceneTree

const HUB_SCENE: String = "res://deprecated/legacy_maps/hub_town/hub_town.tscn"
const SAVE_PATH: String = "user://visual_audit_progress.cfg"
const SETTINGS_PATH: String = "user://visual_audit_settings.json"
const SCREENSHOT_PATH: String = "user://shackled_beast_visual_audit.png"
const FAKE_PADS: Array[int] = [6, 7, 8]
const MAX_WAIT_SECONDS: float = 10.0

var _passes: int = 0
var _failures: PackedStringArray = PackedStringArray()
var _want_screenshot: bool = false


func _initialize() -> void:
	var all_args: PackedStringArray = OS.get_cmdline_args() + OS.get_cmdline_user_args()
	_want_screenshot = all_args.has("--screenshot")
	_run.call_deferred()


func _run() -> void:
	print("Everwood Gate 3: Shackled Beast 4-Player Split-Screen Visual Audit")
	DirAccess.remove_absolute(ProjectSettings.globalize_path(SAVE_PATH))
	PartyProgress.current.use_save_file(SAVE_PATH)
	SaveManager.remove(SETTINGS_PATH)
	SettingsManager.current.use_settings_file(SETTINGS_PATH)
	PartyProgress.current.apply_full_endgame_kit_for_testing()
	LevelBase.solo_youth_boot = false
	change_scene_to_file(HUB_SCENE)
	await _frames(6)

	var network: NetworkManager = NetworkManager.current
	network.host_game()
	for pad: int in FAKE_PADS:
		network.request_local_player(pad, NetworkManager.ANY_CLASS, InputComponent.AssistMode.ADVENTURER)
	await _frames(6)

	var hub: HubTown = current_scene as HubTown
	if hub == null or hub.raid_portal == null:
		_check(false, "hub town and raid portal loaded for split-screen audit")
		_finish(1)
		return

	var actor_idx: int = 0
	for actor: ActorBase in hub.actors.values():
		var angle: float = TAU * actor_idx / maxf(1.0, hub.actors.size())
		actor.place_at(Transform3D(Basis.IDENTITY, hub.raid_portal.global_position + Vector3(cos(angle), 0.0, sin(angle)) * 1.0))
		if actor.input != null:
			actor.input.inject_move(Vector2.ZERO)
		actor_idx += 1
	var waited: float = 0.0
	while waited < MAX_WAIT_SECONDS and not (InstanceManager.current.instance_id == InstanceManager.DUNGEON_DOJO
			and InstanceManager.current.is_live() and current_scene is DungeonDojo):
		await physics_frame
		waited += 1.0 / 60.0
	await _frames(10)

	var dojo: DungeonDojo = current_scene as DungeonDojo
	if dojo == null or dojo.grid == null:
		_check(false, "DungeonDojo split-screen grid active")
		_finish(1)
		return

	var grid: SplitScreenViewportGrid = dojo.grid
	_check(grid.view_count() == 4, "4-player split-screen grid shows all 4 quadrants (%d)" % grid.view_count())

	var party: Array[ActorBase] = []
	for seat: PartyMember in network.ordered_members():
		var member_actor: ActorBase = dojo.actors.get(seat.player_id) as ActorBase
		if member_actor != null:
			party.append(member_actor)
	if party.size() < 4:
		_check(false, "4 party actors present in DungeonDojo (%d)" % party.size())
		_finish(1)
		return
	var origin_spot: Vector3 = party[0].global_position + Vector3(0.0, 0.0, -5.0)
	var wolf: WildMob = _spawn_audit_beast(dojo, Bestiary.FURROW_WOLF, origin_spot)
	await _frames(4)
	wolf.shackled_beast.force_glimmer_exposed(6.0)
	# Frame all 4 players around the Furrow-Wolf within 6.0 m so every 4.8 m eye-line camera views the clasp & decal.
	var seat_offsets: Array[Vector3] = [
		Vector3(0.0, 0.0, 4.2),
		Vector3(-2.6, 0.0, 3.6),
		Vector3(2.6, 0.0, 3.6),
		Vector3(1.6, 0.0, 4.8),
	]
	for idx: int in mini(party.size(), 4):
		var hero: ActorBase = party[idx]
		var pos: Vector3 = wolf.global_position + seat_offsets[idx]
		var look_dir: Vector3 = (wolf.global_position - pos).normalized()
		var yaw: float = atan2(-look_dir.x, -look_dir.z)
		hero.place_at(Transform3D(Basis(Vector3.UP, yaw), pos))
		if hero.input != null:
			hero.input.inject_move(Vector2.ZERO)
		var cam: PlayerCamera = grid.camera_for(hero.player_id)
		if cam != null:
			cam.yaw = yaw
			cam.set_pitch_degrees(PlayerCamera.CAM_DEFAULT_PITCH_DEG)
	await _frames(20)

	var av: ActorVisuals = wolf.visuals
	var decal: MeshInstance3D = av.shackle_seal_decal() if av != null else null
	var collar: Node3D = av.shackle_collar() if av != null else null
	var decal_mat: ShaderMaterial = av.shackle_seal_material() if av != null else null
	var collar_mat: ShaderMaterial = av.shackle_material() if av != null else null
	var quad_mesh: QuadMesh = decal.mesh as QuadMesh if decal != null else null
	_check(decal != null and quad_mesh != null and quad_mesh.size.is_equal_approx(Vector2(0.5, 0.5))
		and decal.is_visible_in_tree() and collar != null and collar.is_visible_in_tree(),
		"0.5 m Maker-Seal decal and physical shackle collar are visible in scene tree")
	var bright: float = float(decal_mat.get_shader_parameter(&"emissive_brightness")) if decal_mat != null else 0.0
	var collar_emissive: float = float(collar_mat.get_shader_parameter(&"emissive_strength")) if collar_mat != null else 0.0
	var counter_col: Color = decal_mat.get_shader_parameter(&"sign_color") as Color if decal_mat != null else Color.BLACK
	_check(is_equal_approx(bright, 2.8) and is_equal_approx(collar_emissive, 2.8)
		and counter_col.is_equal_approx(ShackledBeastResource.sign_color(ScribeSignResource.Sign.SIGN_WARM_HEARTH)),
		"Glimmer-Spot decal and shackle emissive brightness set to 2.8x in counter Sign RGB palette")

	var all_quadrants_visible: bool = true
	var quadrant_details: PackedStringArray = PackedStringArray()
	for idx: int in mini(party.size(), 4):
		var hero: ActorBase = party[idx]
		var cam: PlayerCamera = grid.camera_for(hero.player_id)
		var vp: SubViewport = grid.viewport_for(hero.player_id)
		var hud: PlayerHUD = dojo.huds.get(hero.player_id) as PlayerHUD
		var cross: CrossGrimoireHUD = hud.cross_grimoire if hud != null else null
		if cam == null or vp == null or decal == null:
			all_quadrants_visible = false
			continue
		var eye_height: float = cam.global_position.y - hero.global_position.y
		var vp_size: Vector2 = Vector2(vp.size)
		var in_frustum: bool = cam.is_position_in_frustum(decal.global_position) and cam.is_position_in_frustum(collar.global_position)
		var proj: Vector2 = cam.unproject_position(decal.global_position)
		var in_rect: bool = Rect2(Vector2.ZERO, vp_size).has_point(proj)
		# Measure projected 0.5 m decal span in pixels at this 4.8 m eye-line camera.
		var right_edge: Vector2 = cam.unproject_position(decal.global_position + cam.global_basis.x * 0.25)
		var left_edge: Vector2 = cam.unproject_position(decal.global_position - cam.global_basis.x * 0.25)
		var span_px: float = right_edge.distance_to(left_edge)
		var hud_ok: bool = cross != null and cross.ribbon_text().contains("Feed him a coal") and cross.is_counter_sign_flashing()
		var q_ok: bool = eye_height >= 4.2 and eye_height <= 5.4 and vp_size.x > 100.0 and vp_size.y > 100.0 \
			and in_frustum and in_rect and span_px >= 12.0 and hud_ok
		all_quadrants_visible = all_quadrants_visible and q_ok
		quadrant_details.append("Q%d(eye=%.2fm,px=%.1f,in=%s,hud=%s)" % [idx + 1, eye_height, span_px, str(in_rect), str(hud_ok)])
	_check(all_quadrants_visible,
		"all 4 split-screen quadrants at 4.8 m eye-line distinctly frame the 0.5 m decal, shackle glow, and flashing HUD couplet: %s"
		% ", ".join(quadrant_details))

	if _want_screenshot:
		await _capture_audit_screenshot(grid)

	wolf.queue_free()
	await _frames(2)
	network.leave_game()
	DirAccess.remove_absolute(ProjectSettings.globalize_path(SAVE_PATH))
	SaveManager.remove(SETTINGS_PATH)
	_finish(0 if _failures.is_empty() else 1)


func _spawn_audit_beast(dojo: DungeonDojo, variant_id: StringName, where: Vector3) -> WildMob:
	var mob: WildMob = WildMob.new()
	mob.variant = Bestiary.variant(variant_id)
	mob.loadout = Bestiary.loadout(mob.variant)
	mob.name = "AuditShackledBeast"
	mob.player_id = StringName("audit_%s" % variant_id)
	mob.set_multiplayer_authority(1)
	dojo.actors_root.add_child(mob)
	mob.spawn_at(Transform3D(Basis.IDENTITY, where))
	mob.engaged = true
	return mob


func _capture_audit_screenshot(grid: SplitScreenViewportGrid) -> void:
	await process_frame
	if DisplayServer.get_name() == "headless":
		print("  info headless dummy driver active: 4-quadrant split-screen projection and 2.8x shader audit verified without GPU framebuffer")
		return
	var tex: ViewportTexture = root.get_viewport().get_texture()
	var img: Image = tex.get_image() if tex != null else null
	if img != null and not img.is_empty():
		var err: Error = img.save_png(SCREENSHOT_PATH)
		print("  info saved split-screen audit screenshot to %s (%s)" % [SCREENSHOT_PATH, error_string(err)])
	elif grid.viewports().size() == 4:
		var q_img: Image = grid.viewports()[0].get_texture().get_image()
		if q_img != null and not q_img.is_empty():
			q_img.save_png(SCREENSHOT_PATH)


func _frames(count: int) -> void:
	for index: int in count:
		await physics_frame


func _check(condition: bool, label: String) -> void:
	if condition:
		_passes += 1
		print("  ok   " + label)
	else:
		_failures.append(label)
		print("  FAIL " + label)


func _finish(code: int) -> void:
	print("%d passed, %d failed" % [_passes, _failures.size()])
	if _failures.is_empty():
		print("GATE 3 VISUAL AUDIT PASSED")
	else:
		print("FAILED: " + "; ".join(_failures))
	quit(code)
