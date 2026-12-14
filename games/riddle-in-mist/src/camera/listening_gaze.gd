class_name ListeningGaze
extends Node

## 2-Beat Listening Gaze controller & directional 25-degree acoustic cone (ADR-008, SPEC.md §4.3).
## Beat 1 (>= 0.4s): subtle focal settle (-2 deg) + acoustic hush.
## Beat 2 (>= 1.2s continuous dwell OR Confirm Y/E after Beat 1): logs clue to WorldState + charcoal scratch cue.

const BEAT_ONE_SEC: float = 0.40
const BEAT_TWO_SEC: float = 1.20
const CONE_HALF_ANGLE_DEG: float = 25.0
const CONE_BOOST_DB: float = 4.0
const BEAT_ONE_FOCAL_NUDGE_DEG: float = -2.0
const LOS_MASK: int = 17 # WORLD_GEOMETRY (1) | CAMERA_OCCLUDER (16)


class GazeSettleState:
	var focused_clue_id: StringName = &""
	var dwell_sec: float = 0.0
	var beat_one_settled: bool = false

	func reset() -> void:
		focused_clue_id = &""
		dwell_sec = 0.0
		beat_one_settled = false


class GazeStepResult:
	var just_settled_beat_one: bool = false
	var settled_clue_id: StringName = &""
	var just_logged_clue_id: StringName = &""


var camera_controller: CameraController = null
var audio_director: M0AudioDirector = null
var domain_cell: DomainCell = null
var settle_state: GazeSettleState = GazeSettleState.new()
var last_logged_note: String = ""

var _exclude_rids: Array[RID] = []
var _pending_confirm: bool = false


func _ready() -> void:
	process_physics_priority = 15
	if get_parent() is CollisionObject3D:
		var col: CollisionObject3D = get_parent() as CollisionObject3D
		if not _exclude_rids.has(col.get_rid()):
			_exclude_rids.append(col.get_rid())


func configure(cam: CameraController, audio: M0AudioDirector, domain: DomainCell = null) -> void:
	camera_controller = cam
	audio_director = audio
	domain_cell = domain


## Pure deterministic 2-beat state machine (tested directly in Layer 1 GUT).
static func step_gaze_settle(
	state: GazeSettleState,
	is_gaze_active: bool,
	candidate_clue_id: StringName,
	already_logged: bool,
	confirm_pressed: bool,
	delta: float
) -> GazeStepResult:
	var res: GazeStepResult = GazeStepResult.new()
	if not is_gaze_active or candidate_clue_id == &"" or already_logged:
		state.reset()
		return res

	if state.focused_clue_id != candidate_clue_id:
		state.focused_clue_id = candidate_clue_id
		state.dwell_sec = 0.0
		state.beat_one_settled = false

	state.dwell_sec += maxf(0.0, delta)

	if not state.beat_one_settled and state.dwell_sec >= BEAT_ONE_SEC - 0.0001:
		state.beat_one_settled = true
		res.just_settled_beat_one = true
		res.settled_clue_id = candidate_clue_id

	if state.beat_one_settled and (state.dwell_sec >= BEAT_TWO_SEC - 0.0001 or confirm_pressed):
		res.just_logged_clue_id = candidate_clue_id
		state.reset()

	return res


static func is_in_gaze_cone(
	cam_pos: Vector3,
	cam_forward: Vector3,
	target_pos: Vector3,
	max_distance_m: float,
	cone_half_angle_deg: float = CONE_HALF_ANGLE_DEG
) -> bool:
	var to_target: Vector3 = target_pos - cam_pos
	var dist: float = to_target.length()
	if dist <= 0.001 or dist > max_distance_m:
		return false
	var dir: Vector3 = to_target / dist
	var fwd: Vector3 = cam_forward.normalized()
	var angle_deg: float = rad_to_deg(acos(clampf(fwd.dot(dir), -1.0, 1.0)))
	return angle_deg <= cone_half_angle_deg


static func compute_cone_boost_db(
	cam_pos: Vector3,
	cam_forward: Vector3,
	target_pos: Vector3,
	max_distance_m: float,
	is_gaze_active: bool
) -> float:
	if not is_gaze_active:
		return 0.0
	if is_in_gaze_cone(cam_pos, cam_forward, target_pos, max_distance_m, CONE_HALF_ANGLE_DEG):
		return CONE_BOOST_DB
	return 0.0


## Called by PlayerController on Y/E Interact so Beat 1 Gaze Confirm takes priority while gazing.
func try_confirm_gaze_clue() -> bool:
	if not InputRouter.is_gaze_active:
		return false
	if not settle_state.beat_one_settled or settle_state.focused_clue_id == &"":
		return false
	if WorldState.has_clue(settle_state.focused_clue_id):
		return false

	var clue_id: StringName = settle_state.focused_clue_id
	settle_state.reset()
	_commit_logged_clue(clue_id)
	return true


func _physics_process(delta: float) -> void:
	var gaze_active: bool = InputRouter.is_gaze_active
	if audio_director != null:
		audio_director.set_gaze_focus_weight(1.0 if gaze_active else 0.0)

	if camera_controller == null:
		return
	var cam: Camera3D = camera_controller.get_active_camera()
	if cam == null:
		return

	var cam_pos: Vector3 = cam.global_position
	var cam_fwd: Vector3 = -cam.global_basis.z

	var best_anchor: ClueAnchor = _evaluate_anchors_and_audio(cam_pos, cam_fwd, gaze_active)
	var candidate_id: StringName = best_anchor.clue_id if best_anchor != null else &""
	var already_logged: bool = candidate_id != &"" and WorldState.has_clue(candidate_id)

	var step_res: GazeStepResult = step_gaze_settle(
		settle_state,
		gaze_active,
		candidate_id,
		already_logged,
		_pending_confirm,
		delta
	)
	_pending_confirm = false

	camera_controller.set_gaze_focal_nudge_deg(BEAT_ONE_FOCAL_NUDGE_DEG if settle_state.beat_one_settled else 0.0)

	if step_res.just_settled_beat_one:
		EventBus.gaze_beat_one_settled.emit(step_res.settled_clue_id)
		if audio_director != null:
			audio_director.play_cue(&"gaze_hush", -12.0)

	if step_res.just_logged_clue_id != &"":
		_commit_logged_clue(step_res.just_logged_clue_id)


func _commit_logged_clue(clue_id: StringName) -> void:
	if camera_controller != null:
		camera_controller.set_gaze_focal_nudge_deg(0.0)
	var logged: bool = WorldState.log_clue(clue_id)
	if logged:
		last_logged_note = String(clue_id)
		if audio_director != null:
			audio_director.play_cue(&"charcoal_scratch", -9.0)


func _evaluate_anchors_and_audio(cam_pos: Vector3, cam_fwd: Vector3, gaze_active: bool) -> ClueAnchor:
	var tree: SceneTree = get_tree()
	if tree == null:
		return null

	var best_anchor: ClueAnchor = null
	var best_dot: float = -1.0

	var nodes: Array[Node] = tree.get_nodes_in_group(&"clue_anchors")
	for node: Node in nodes:
		if not (node is ClueAnchor):
			continue
		var anchor: ClueAnchor = node as ClueAnchor
		if not anchor.is_observable(domain_cell):
			anchor.set_cone_boost_db(0.0)
			continue

		var anchor_pos: Vector3 = anchor.global_position + Vector3.UP * 0.65

		var boost_db: float = compute_cone_boost_db(cam_pos, cam_fwd, anchor_pos, anchor.max_gaze_distance_m, gaze_active)
		anchor.set_cone_boost_db(boost_db)

		if not gaze_active or anchor.clue_id == &"" or WorldState.has_clue(anchor.clue_id):
			continue
		if boost_db <= 0.0:
			continue
		if not _has_line_of_sight(cam_pos, anchor_pos):
			continue

		var dir: Vector3 = (anchor_pos - cam_pos).normalized()
		var dot_val: float = cam_fwd.normalized().dot(dir)
		if dot_val > best_dot:
			best_dot = dot_val
			best_anchor = anchor

	return best_anchor


func _has_line_of_sight(from_pos: Vector3, to_pos: Vector3) -> bool:
	if camera_controller == null or not camera_controller.is_inside_tree():
		return true
	var world: World3D = camera_controller.get_world_3d()
	if world == null:
		return true
	var query: PhysicsRayQueryParameters3D = PhysicsRayQueryParameters3D.create(
		from_pos,
		to_pos,
		LOS_MASK,
		_exclude_rids
	)
	var hit: Dictionary = world.direct_space_state.intersect_ray(query)
	return hit.is_empty()
