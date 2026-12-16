class_name SheepHerdController
extends Node3D
## Living pastoral Highland sheep herd (M2.2a). Soft personal-space yield, hard
## White-Stone refusal clamp until the glen is resolved, then shore migration.
## Sheep positions are expressed in the herd's parent space (assumed world-aligned).

signal sheep_bleated(sheep_index: int, world_pos: Vector3)

const STATE_GRAZING: StringName = &"GRAZING"
const STATE_WATCHFUL: StringName = &"WATCHFUL"
const STATE_AMBLE: StringName = &"AMBLE"

const BLEAT_COOLDOWN_SEC: float = 4.0
const AVOIDANCE_RADIUS_M: float = 2.6
const SEPARATION_RADIUS_M: float = 1.35
const WHITE_STONE_CLAMP_X: float = 42.8
const NERVOUS_X: float = 40.0
const AMBLE_SPEED: float = 0.55
const TROT_SPEED: float = 1.6
const MIN_X: float = 30.0
const RESOLVED_MAX_X: float = 64.0
const MIN_Z: float = 3.0
const MAX_Z: float = 26.0
const SHORE_ZONE_MIN_X: float = 50.0
const SHORE_ZONE_MIN_Z: float = 6.0
const SHORE_ZONE_MAX_Z: float = 20.0
const TARN_DIR: Vector3 = Vector3(1.0, 0.0, 0.0)
const PASTURE_CENTER: Vector3 = Vector3(37.5, 3.2, 11.5)

@export var sheep_scene: PackedScene = null
@export_range(5, 7) var sheep_count: int = 6
@export var base_ground_y: float = 3.2

var is_glen_resolved: bool = false

var _player: Node3D = null
var _height_sampler: Callable = Callable()
var _roots: Array[Node3D] = []
var _heads: Array[Node3D] = []
var _states: Array[StringName] = []
var _timers: Array[float] = []
var _cycles: Array[int] = []
var _targets: Array[Vector3] = []
var _yaws: Array[float] = []
var _time: float = 0.0
var _last_bleat_time: float = -1000.0
var _spawned: bool = false


func _ready() -> void:
	if not EventBus.myth_state_changed.is_connected(_on_myth_state_changed):
		var _e: int = EventBus.myth_state_changed.connect(_on_myth_state_changed)
	_spawn_herd()


func _exit_tree() -> void:
	if EventBus.myth_state_changed.is_connected(_on_myth_state_changed):
		EventBus.myth_state_changed.disconnect(_on_myth_state_changed)


func configure(player_node: Node3D, height_sampler: Callable = Callable(), start_resolved: bool = false) -> void:
	_player = player_node
	_height_sampler = height_sampler
	is_glen_resolved = start_resolved
	for i: int in range(_roots.size()):
		_apply_height(i)


func set_sheep_scene(scene: PackedScene) -> void:
	sheep_scene = scene
	if _spawned:
		for r: Node3D in _roots:
			r.queue_free()
		_roots.clear()
		_heads.clear()
		_states.clear()
		_timers.clear()
		_cycles.clear()
		_targets.clear()
		_yaws.clear()
		_spawned = false
		_spawn_herd()


func set_glen_resolved(resolved: bool) -> void:
	is_glen_resolved = resolved


func get_sheep_count() -> int:
	return _roots.size()


func get_sheep_positions() -> Array[Vector3]:
	var out: Array[Vector3] = []
	for r: Node3D in _roots:
		out.append(r.position)
	return out


func get_sheep_states() -> Array[StringName]:
	return _states.duplicate()


func get_sheep_root(idx: int) -> Node3D:
	if idx < 0 or idx >= _roots.size():
		return null
	return _roots[idx]


func _physics_process(delta: float) -> void:
	if _player != null and is_instance_valid(_player):
		step_herd(delta, _player.global_position, true)
	else:
		step_herd(delta, Vector3.ZERO, false)


func step_herd(delta: float, player_pos: Vector3, has_player: bool = true) -> void:
	_time += delta
	var n: int = _roots.size()
	var max_x: float = RESOLVED_MAX_X if is_glen_resolved else WHITE_STONE_CLAMP_X
	for i: int in range(n):
		var pos: Vector3 = _roots[i].position
		var move: Vector3 = Vector3.ZERO
		var yielding: bool = false
		var away: Vector3 = Vector3.ZERO
		if has_player:
			away = Vector3(pos.x - player_pos.x, 0.0, pos.z - player_pos.z)
			var d: float = away.length()
			if d < AVOIDANCE_RADIUS_M:
				yielding = true
				var dir: Vector3 = away / d if d > 0.001 else Vector3(-1.0, 0.0, 0.0)
				away = dir
				move = dir * TROT_SPEED
				if _time - _last_bleat_time >= BLEAT_COOLDOWN_SEC:
					_last_bleat_time = _time
					sheep_bleated.emit(i, _roots[i].position)
		# Soft separation
		for j: int in range(n):
			if j == i:
				continue
			var off: Vector3 = pos - _roots[j].position
			off.y = 0.0
			var od: float = off.length()
			if od < SEPARATION_RADIUS_M:
				var sdir: Vector3 = off / od if od > 0.001 else Vector3(float(i - j), 0.0, 0.3).normalized()
				move += sdir * (SEPARATION_RADIUS_M - od) * 0.8
		if yielding:
			_states[i] = STATE_WATCHFUL
			_timers[i] = 1.5
		else:
			_update_state(i, delta, pos, player_pos, has_player)
			if _states[i] == STATE_AMBLE:
				var to_t: Vector3 = _targets[i] - pos
				to_t.y = 0.0
				if to_t.length() < 0.3:
					_timers[i] = 0.0
				else:
					move += to_t.normalized() * AMBLE_SPEED
		pos += move * delta
		pos.x = clampf(pos.x, MIN_X, max_x)
		pos.z = clampf(pos.z, MIN_Z, MAX_Z)
		_roots[i].position = pos
		_apply_height(i)
		_pose(i, delta, move, player_pos, has_player)


func _update_state(i: int, delta: float, pos: Vector3, _player_pos: Vector3, _has_player: bool) -> void:
	_timers[i] -= delta
	var in_zone: bool = pos.x >= SHORE_ZONE_MIN_X
	if is_glen_resolved and not in_zone and _states[i] != STATE_AMBLE:
		_states[i] = STATE_AMBLE
		_targets[i] = _pick_target(i)
		_timers[i] = 60.0
		return
	if is_glen_resolved and not in_zone:
		return
	if _timers[i] > 0.0:
		return
	_cycles[i] += 1
	var roll: int = (i * 7 + _cycles[i] * 3) % 5
	if roll == 0 or roll == 1:
		_states[i] = STATE_GRAZING
		_timers[i] = 4.0 + float(i % 3)
	elif roll == 2:
		_states[i] = STATE_WATCHFUL
		_timers[i] = 2.5 + float(i % 2)
	else:
		_states[i] = STATE_AMBLE
		_targets[i] = _pick_target(i)
		_timers[i] = 8.0


func _pick_target(i: int) -> Vector3:
	var a: float = float(i * 5 + _cycles[i] * 3 + 1)
	var fx: float = 0.5 + 0.5 * sin(a * 1.7)
	var fz: float = 0.5 + 0.5 * sin(a * 2.3 + 1.0)
	if is_glen_resolved:
		return Vector3(
			lerpf(SHORE_ZONE_MIN_X, RESOLVED_MAX_X, fx), 0.0, lerpf(SHORE_ZONE_MIN_Z, SHORE_ZONE_MAX_Z, fz))
	return Vector3(
		lerpf(PASTURE_CENTER.x - 5.0, NERVOUS_X - 0.5, fx), 0.0, lerpf(MIN_Z + 2.0, MAX_Z - 2.0, fz))


func _pose(i: int, delta: float, move: Vector3, player_pos: Vector3, has_player: bool) -> void:
	var root: Node3D = _roots[i]
	var pos: Vector3 = root.position
	var state: StringName = _states[i]
	var nervous: bool = (not is_glen_resolved) and pos.x >= NERVOUS_X
	var head_pitch: float = 0.0
	var want_yaw: float = _yaws[i]
	var look_yaw: float = 0.0
	if move.length() > 0.05 and not nervous:
		want_yaw = atan2(move.x, move.z)
	if nervous:
		want_yaw = atan2(TARN_DIR.x, TARN_DIR.z)
		head_pitch = -0.25
	elif state == STATE_GRAZING:
		head_pitch = 0.65 + 0.06 * sin(_time * 6.0 + float(i))
	elif state == STATE_WATCHFUL:
		head_pitch = -0.2
		var tgt: Vector3 = TARN_DIR
		if has_player:
			tgt = Vector3(player_pos.x - pos.x, 0.0, player_pos.z - pos.z)
		if tgt.length() > 0.01:
			look_yaw = clampf(wrapf(atan2(tgt.x, tgt.z) - want_yaw, -PI, PI), -0.9, 0.9)
	_yaws[i] = lerp_angle(_yaws[i], want_yaw, clampf(delta * 3.0, 0.0, 1.0))
	root.rotation.y = _yaws[i]
	var head: Node3D = _heads[i]
	var k: float = clampf(delta * 4.0, 0.0, 1.0)
	head.rotation.x = lerpf(head.rotation.x, head_pitch, k)
	head.rotation.y = lerpf(head.rotation.y, look_yaw, k)


func _apply_height(i: int) -> void:
	var p: Vector3 = _roots[i].position
	var y: float = base_ground_y
	if _height_sampler.is_valid():
		var h: Variant = _height_sampler.call(p.x, p.z)
		if h is float:
			var hf: float = h
			y = hf
	p.y = y
	_roots[i].position = p


func _on_myth_state_changed(_myth_id: StringName, _previous_state: StringName, next_state: StringName) -> void:
	if next_state == MythEncounterFSM.STATE_RESOLVED_GLEN:
		set_glen_resolved(true)


func _spawn_herd() -> void:
	if _spawned:
		return
	_spawned = true
	var count: int = clampi(sheep_count, 5, 7)
	for i: int in range(count):
		var root: Node3D = null
		var head: Node3D = null
		if sheep_scene != null:
			var inst: Node = sheep_scene.instantiate()
			if inst is Node3D:
				root = Node3D.new()
				var visual: Node3D = inst as Node3D
				# Align -Z forward GLB to SheepHerdController +Z movement basis & apply matte wool calibration
				visual.rotation.y = PI
				GlbAssetKit.calibrate_standard_materials(visual, Color(0.93, 0.91, 0.87, 1.0), 0.92, 0.02)
				root.add_child(visual)
				var found: Node = root.find_child("HeadPivot", true, false)
				if found is Node3D:
					head = found as Node3D
		if root == null:
			var default_glb: Node3D = GlbAssetKit.build_calibrated_sheep()
			if default_glb != null:
				root = Node3D.new()
				default_glb.rotation.y = PI
				root.add_child(default_glb)
			else:
				root = _build_placeholder()
				head = root.get_node("HeadPivot") as Node3D
		if head == null:
			head = Node3D.new()
			head.name = "HeadPivot"
			root.add_child(head)
		root.name = "Sheep%d" % i
		var ang: float = float(i) / float(count) * TAU
		var ring: float = 1.8 + float(i % 3) * 0.9
		root.position = Vector3(
			PASTURE_CENTER.x - 1.5 + cos(ang) * ring, base_ground_y, PASTURE_CENTER.z + sin(ang) * ring)
		add_child(root)
		_roots.append(root)
		_heads.append(head)
		_states.append(STATE_GRAZING)
		_timers.append(2.0 + float(i) * 0.7)
		_cycles.append(0)
		_targets.append(root.position)
		_yaws.append(float(i) * 1.1)
		_apply_height(i)


func _mat(color: Color) -> StandardMaterial3D:
	var m: StandardMaterial3D = StandardMaterial3D.new()
	m.albedo_color = color
	m.roughness = 1.0
	return m


func _mesh_node(mesh: Mesh, color: Color, pos: Vector3, scl: Vector3) -> MeshInstance3D:
	var mi: MeshInstance3D = MeshInstance3D.new()
	mi.mesh = mesh
	mi.material_override = _mat(color)
	mi.position = pos
	mi.scale = scl
	return mi


func _build_placeholder() -> Node3D:
	var root: Node3D = Node3D.new()
	var wool: Color = Color(0.82, 0.79, 0.70)
	var dark: Color = Color(0.13, 0.11, 0.10)
	var sph: SphereMesh = SphereMesh.new()
	sph.radius = 0.5
	sph.height = 1.0
	root.add_child(_mesh_node(sph, wool, Vector3(0.0, 0.62, 0.0), Vector3(0.8, 0.7, 1.15)))
	var leg: CylinderMesh = CylinderMesh.new()
	leg.top_radius = 0.045
	leg.bottom_radius = 0.04
	leg.height = 0.4
	for sx: float in [-0.2, 0.2]:
		for sz: float in [-0.32, 0.32]:
			root.add_child(_mesh_node(leg, dark, Vector3(sx, 0.2, sz), Vector3.ONE))
	var head: Node3D = Node3D.new()
	head.name = "HeadPivot"
	head.position = Vector3(0.0, 0.78, 0.5)
	root.add_child(head)
	head.add_child(_mesh_node(sph, dark, Vector3(0.0, 0.0, 0.14), Vector3(0.26, 0.28, 0.4)))
	head.add_child(_mesh_node(sph, dark, Vector3(-0.17, 0.08, 0.04), Vector3(0.18, 0.06, 0.1)))
	head.add_child(_mesh_node(sph, dark, Vector3(0.17, 0.08, 0.04), Vector3(0.18, 0.06, 0.1)))
	return root
