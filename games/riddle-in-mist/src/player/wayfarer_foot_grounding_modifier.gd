class_name WayfarerFootGroundingModifier
extends SkeletonModifier3D

## Anatomically grounded 2-bone Foot IK, Pelvis Drop, Ankle Surface-Normal Alignment,
## and Spine Trail-Runner Lean for the Mixamo-rigged Wayfarer Skeleton3D (Godot 4.7.2).
## Runs immediately after AnimationPlayer inside SkeletonModifier3D._process_modification()
## so boots stay planted firmly on flat basalt, 22.5-deg scree slopes, rock steps, and wet peat.

const DEFAULT_MAX_PELVIS_DROP_M: float = 0.28
const DEFAULT_MAX_FOOT_DELTA_M: float = 0.36
const DEFAULT_MAX_ANKLE_TILT_DEG: float = 26.0
const DEFAULT_MAX_REACH_RATIO: float = 0.992
const FOOT_RAY_UP_M: float = 0.62
const FOOT_RAY_DOWN_M: float = 0.56
const GROUND_COLLISION_MASK: int = 3 # WORLD_GEOMETRY (1) | SURFACE_MESH (2)

@export var max_pelvis_drop_m: float = DEFAULT_MAX_PELVIS_DROP_M
@export var max_foot_delta_m: float = DEFAULT_MAX_FOOT_DELTA_M
@export var max_ankle_tilt_deg: float = DEFAULT_MAX_ANKLE_TILT_DEG

var _player_body: CharacterBody3D = null
var _exclude_rids: Array[RID] = []

var _bones_resolved: bool = false
var _idx_hips: int = -1
var _idx_spine: int = -1
var _idx_spine1: int = -1
var _idx_l_up: int = -1
var _idx_l_leg: int = -1
var _idx_l_foot: int = -1
var _idx_r_up: int = -1
var _idx_r_leg: int = -1
var _idx_r_foot: int = -1

var _l_thigh_len: float = 0.345
var _l_shin_len: float = 0.345
var _r_thigh_len: float = 0.345
var _r_shin_len: float = 0.345
var _l_rest_ankle_y: float = 0.150
var _r_rest_ankle_y: float = 0.148

## Live locomotion inputs updated each physics tick from PlayerController
var _is_grounded: bool = true
var _ik_weight: float = 1.0
var _visual_sink_m: float = 0.0
var _spine_lean_pitch_rad: float = 0.0
var _spine_shiver_roll_rad: float = 0.0

## Smoothed foot grounding state (zero jitter over rocky steps)
var _smoothed_pelvis_drop: float = 0.0
var _smoothed_l_delta: float = 0.0
var _smoothed_r_delta: float = 0.0
var _smoothed_l_normal: Vector3 = Vector3.UP
var _smoothed_r_normal: Vector3 = Vector3.UP

## Last-frame diagnostic telemetry (read by GUT tests & inspection)
var last_pelvis_drop_m: float = 0.0
var last_left_delta_m: float = 0.0
var last_right_delta_m: float = 0.0
var last_left_ankle_world_y: float = 0.0
var last_right_ankle_world_y: float = 0.0


func configure(player_body: CharacterBody3D) -> void:
	_player_body = player_body
	_exclude_rids.clear()
	if _player_body != null:
		_exclude_rids.append(_player_body.get_rid())
	_bones_resolved = false


func set_locomotion_state(
	grounded: bool,
	visual_sink_m: float,
	spine_lean_pitch_rad: float,
	spine_shiver_roll_rad: float
) -> void:
	_is_grounded = grounded
	_visual_sink_m = clampf(visual_sink_m, 0.0, 0.25)
	_spine_lean_pitch_rad = clampf(spine_lean_pitch_rad, -0.35, 0.35)
	_spine_shiver_roll_rad = clampf(spine_shiver_roll_rad, -0.12, 0.12)


## --- Pure Deterministic Biomechanics Math (Unit-Tested in GUT) ---

static func solve_pelvis_drop(
	left_delta_y: float,
	right_delta_y: float,
	max_drop_m: float = DEFAULT_MAX_PELVIS_DROP_M
) -> float:
	var lowest: float = minf(left_delta_y, right_delta_y)
	return clampf(minf(0.0, lowest), -max_drop_m, 0.0)


static func compute_foot_plant_weight(
	anim_lift_m: float,
	plant_start_m: float = 0.025,
	plant_end_m: float = 0.14
) -> float:
	if anim_lift_m <= plant_start_m:
		return 1.0
	if anim_lift_m >= plant_end_m:
		return 0.0
	var t: float = (anim_lift_m - plant_start_m) / maxf(0.0001, plant_end_m - plant_start_m)
	return 1.0 - (t * t * (3.0 - 2.0 * t))


static func compute_clamped_normal_tilt(
	surface_normal: Vector3,
	max_tilt_deg: float = DEFAULT_MAX_ANKLE_TILT_DEG
) -> Quaternion:
	var n: Vector3 = surface_normal.normalized() if surface_normal.length_squared() > 0.0001 else Vector3.UP
	var dot_up: float = clampf(Vector3.UP.dot(n), -1.0, 1.0)
	var angle: float = acos(dot_up)
	if angle < 0.001:
		return Quaternion.IDENTITY
	var axis: Vector3 = Vector3.UP.cross(n)
	if axis.length_squared() < 0.000001:
		return Quaternion.IDENTITY
	var clamped_angle: float = minf(angle, deg_to_rad(max_tilt_deg))
	return Quaternion(axis.normalized(), clamped_angle)


static func solve_two_bone_knee_position(
	hip: Vector3,
	ankle_target: Vector3,
	thigh_len: float,
	shin_len: float,
	pole_dir: Vector3,
	max_reach_ratio: float = DEFAULT_MAX_REACH_RATIO
) -> Vector3:
	var a: float = maxf(0.05, thigh_len)
	var b: float = maxf(0.05, shin_len)
	var to_target: Vector3 = ankle_target - hip
	var raw_d: float = to_target.length()
	if raw_d < 0.0001:
		to_target = Vector3(0.0, -0.2, 0.0)
		raw_d = 0.2
	var u: Vector3 = to_target / raw_d
	var min_d: float = maxf(0.14, absf(a - b) + 0.02)
	var max_d: float = (a + b) * clampf(max_reach_ratio, 0.85, 0.999)
	var d: float = clampf(raw_d, min_d, max_d)

	# Orthogonalize knee pole direction against hip->ankle axis so knee always bends anatomically forward
	var p: Vector3 = pole_dir - u * pole_dir.dot(u)
	if p.length_squared() < 0.0001:
		p = Vector3(0.0, 0.0, 1.0) - u * u.z
		if p.length_squared() < 0.0001:
			p = Vector3(1.0, 0.0, 0.0)
	p = p.normalized()

	var cos_hip: float = clampf((a * a + d * d - b * b) / (2.0 * a * d), -1.0, 1.0)
	var sin_hip: float = sqrt(maxf(0.0, 1.0 - cos_hip * cos_hip))
	return hip + u * (a * cos_hip) + p * (a * sin_hip)


## --- Godot 4.7 SkeletonModifier3D Execution ---

func _process_modification() -> void:
	var skel: Skeleton3D = get_skeleton()
	if skel == null:
		return
	if not _bones_resolved:
		_resolve_bones(skel)
	if _idx_hips < 0 or _idx_l_foot < 0 or _idx_r_foot < 0:
		return

	var dt: float = clampf(get_process_delta_time(), 0.001, 0.05)
	var target_weight: float = 1.0 if _is_grounded else 0.0
	_ik_weight = lerpf(_ik_weight, target_weight, 1.0 - exp(-14.0 * dt))

	# 1. Measure current animated ankle positions & stride lift BEFORE applying pelvis drop
	var skel_global: Transform3D = skel.global_transform
	var skel_inv: Transform3D = skel_global.affine_inverse()

	var l_foot_pose: Transform3D = skel.get_bone_global_pose(_idx_l_foot)
	var r_foot_pose: Transform3D = skel.get_bone_global_pose(_idx_r_foot)

	# Keep natural stride swing height above rest ankle height so swinging boots never scrape dirt
	var l_anim_lift: float = maxf(0.0, l_foot_pose.origin.y - _l_rest_ankle_y)
	var r_anim_lift: float = maxf(0.0, r_foot_pose.origin.y - _r_rest_ankle_y)

	var l_world_pos: Vector3 = skel_global * l_foot_pose.origin
	var r_world_pos: Vector3 = skel_global * r_foot_pose.origin

	var player_ground_y: float = _player_body.global_position.y if _player_body != null else skel_global.origin.y
	var l_probe: Dictionary = _probe_ground_below(l_world_pos, player_ground_y)
	var r_probe: Dictionary = _probe_ground_below(r_world_pos, player_ground_y)

	var raw_l_delta: float = clampf(_dict_float(l_probe, "delta_y", 0.0), -max_foot_delta_m, max_foot_delta_m)
	var raw_r_delta: float = clampf(_dict_float(r_probe, "delta_y", 0.0), -max_foot_delta_m, max_foot_delta_m)
	var raw_l_nrm: Vector3 = _dict_vec3(l_probe, "normal", Vector3.UP)
	var raw_r_nrm: Vector3 = _dict_vec3(r_probe, "normal", Vector3.UP)

	var foot_alpha: float = 1.0 - exp(-20.0 * dt)
	var pelvis_alpha: float = 1.0 - exp(-15.0 * dt)
	_smoothed_l_delta = lerpf(_smoothed_l_delta, raw_l_delta, foot_alpha)
	_smoothed_r_delta = lerpf(_smoothed_r_delta, raw_r_delta, foot_alpha)
	_smoothed_l_normal = _smoothed_l_normal.lerp(raw_l_nrm, pelvis_alpha).normalized()
	_smoothed_r_normal = _smoothed_r_normal.lerp(raw_r_nrm, pelvis_alpha).normalized()

	var desired_pelvis_drop: float = solve_pelvis_drop(_smoothed_l_delta, _smoothed_r_delta, max_pelvis_drop_m)
	_smoothed_pelvis_drop = lerpf(_smoothed_pelvis_drop, desired_pelvis_drop, pelvis_alpha)

	var active_pelvis_drop: float = _smoothed_pelvis_drop * _ik_weight
	last_pelvis_drop_m = active_pelvis_drop
	last_left_delta_m = _smoothed_l_delta
	last_right_delta_m = _smoothed_r_delta

	# 2. Apply Pelvis Drop to mixamorig_Hips (shifts entire hierarchy cleanly toward downhill foot)
	if absf(active_pelvis_drop) > 0.0005:
		var hips_pose: Transform3D = skel.get_bone_global_pose(_idx_hips)
		hips_pose.origin.y += active_pelvis_drop
		skel.set_bone_global_pose(_idx_hips, hips_pose)

	# 3. Apply anatomical trail-runner forward lean, exertion hunch & Chilled/Soaked shiver on Spine
	# (keeps lower legs & boots planted instead of rotating whole character around waist!)
	if _idx_spine >= 0 and (absf(_spine_lean_pitch_rad) > 0.001 or absf(_spine_shiver_roll_rad) > 0.001):
		_apply_spine_offset(skel, _idx_spine, _spine_lean_pitch_rad * 0.45, _spine_shiver_roll_rad * 0.55)
	if _idx_spine1 >= 0 and (absf(_spine_lean_pitch_rad) > 0.001 or absf(_spine_shiver_roll_rad) > 0.001):
		_apply_spine_offset(skel, _idx_spine1, _spine_lean_pitch_rad * 0.55, _spine_shiver_roll_rad * 0.45)

	if _ik_weight <= 0.01:
		return

	# 4. Solve exact analytical 2-bone IK + ankle normal alignment for Left and Right legs
	var l_target_world_y: float = player_ground_y + _smoothed_l_delta + _l_rest_ankle_y + l_anim_lift - _visual_sink_m
	var r_target_world_y: float = player_ground_y + _smoothed_r_delta + _r_rest_ankle_y + r_anim_lift - _visual_sink_m

	var l_target_world: Vector3 = Vector3(l_world_pos.x, l_target_world_y, l_world_pos.z)
	var r_target_world: Vector3 = Vector3(r_world_pos.x, r_target_world_y, r_world_pos.z)

	var l_target_skel: Vector3 = skel_inv * l_target_world
	var r_target_skel: Vector3 = skel_inv * r_target_world

	_solve_leg_ik(
		skel, _idx_l_up, _idx_l_leg, _idx_l_foot,
		_l_thigh_len, _l_shin_len, l_target_skel,
		l_anim_lift, _smoothed_l_normal, skel_global
	)
	_solve_leg_ik(
		skel, _idx_r_up, _idx_r_leg, _idx_r_foot,
		_r_thigh_len, _r_shin_len, r_target_skel,
		r_anim_lift, _smoothed_r_normal, skel_global
	)

	last_left_ankle_world_y = (skel_global * skel.get_bone_global_pose(_idx_l_foot).origin).y
	last_right_ankle_world_y = (skel_global * skel.get_bone_global_pose(_idx_r_foot).origin).y


func _solve_leg_ik(
	skel: Skeleton3D,
	idx_up: int,
	idx_leg: int,
	idx_foot: int,
	thigh_len: float,
	shin_len: float,
	target_ankle_skel: Vector3,
	anim_lift_m: float,
	world_normal: Vector3,
	skel_global: Transform3D
) -> void:
	var up_pose: Transform3D = skel.get_bone_global_pose(idx_up)
	var leg_pose: Transform3D = skel.get_bone_global_pose(idx_leg)
	var foot_pose: Transform3D = skel.get_bone_global_pose(idx_foot)

	var hip_pos: Vector3 = up_pose.origin
	var cur_knee_pos: Vector3 = leg_pose.origin
	var cur_ankle_pos: Vector3 = foot_pose.origin
	var blended_target: Vector3 = cur_ankle_pos.lerp(target_ankle_skel, _ik_weight)

	# Forward pole vector in Skeleton3D space (+Z is toes/knees forward in Mixamo rest space),
	# subtly blended with animated knee plane so knees always track anatomically forward.
	var mid_pt: Vector3 = (hip_pos + cur_ankle_pos) * 0.5
	var anim_bend: Vector3 = cur_knee_pos - mid_pt
	var pole_dir: Vector3 = Vector3(0.0, 0.0, 1.0)
	if anim_bend.length_squared() > 0.0004 and anim_bend.z > -0.05:
		pole_dir = (Vector3(0.0, 0.0, 1.0) * 0.78 + anim_bend.normalized() * 0.22).normalized()

	var desired_knee: Vector3 = solve_two_bone_knee_position(
		hip_pos, blended_target, thigh_len, shin_len, pole_dir, DEFAULT_MAX_REACH_RATIO
	)

	# Rotate UpLeg by minimal shortest-arc quaternion to place knee exactly at desired_knee
	var cur_thigh_dir: Vector3 = (cur_knee_pos - hip_pos).normalized()
	var new_thigh_dir: Vector3 = (desired_knee - hip_pos).normalized()
	if cur_thigh_dir.length_squared() > 0.001 and new_thigh_dir.length_squared() > 0.001:
		var q_up: Quaternion = Quaternion(cur_thigh_dir, new_thigh_dir)
		up_pose.basis = (Basis(q_up) * up_pose.basis).orthonormalized()
		skel.set_bone_global_pose(idx_up, up_pose)

	# Re-read Leg and Foot after UpLeg update, then rotate Leg to plant ankle at blended_target
	var leg_pose_2: Transform3D = skel.get_bone_global_pose(idx_leg)
	var foot_pose_2: Transform3D = skel.get_bone_global_pose(idx_foot)
	var cur_shin_dir: Vector3 = (foot_pose_2.origin - leg_pose_2.origin).normalized()
	var new_shin_dir: Vector3 = (blended_target - leg_pose_2.origin).normalized()
	if cur_shin_dir.length_squared() > 0.001 and new_shin_dir.length_squared() > 0.001:
		var q_leg: Quaternion = Quaternion(cur_shin_dir, new_shin_dir)
		leg_pose_2.basis = (Basis(q_leg) * leg_pose_2.basis).orthonormalized()
		skel.set_bone_global_pose(idx_leg, leg_pose_2)

	# Tilt Foot gently to match slope normal while planted (zero unnatural tilt while mid-swing)
	var plant_w: float = compute_foot_plant_weight(anim_lift_m) * _ik_weight
	if plant_w > 0.02:
		var skel_normal: Vector3 = (skel_global.basis.inverse() * world_normal).normalized()
		var tilt_q: Quaternion = compute_clamped_normal_tilt(skel_normal, max_ankle_tilt_deg)
		var foot_pose_3: Transform3D = skel.get_bone_global_pose(idx_foot)
		var target_basis: Basis = (Basis(tilt_q) * foot_pose_3.basis).orthonormalized()
		foot_pose_3.basis = foot_pose_3.basis.slerp(target_basis, plant_w)
		skel.set_bone_global_pose(idx_foot, foot_pose_3)


func _apply_spine_offset(skel: Skeleton3D, bone_idx: int, pitch_rad: float, roll_rad: float) -> void:
	var sp: Transform3D = skel.get_bone_global_pose(bone_idx)
	# In Skeleton3D space (+Z forward, +Y up, +X right), positive X rotation pitches torso forward!
	var delta_b: Basis = Basis(Vector3.RIGHT, pitch_rad) * Basis(Vector3.FORWARD, roll_rad)
	sp.basis = (delta_b * sp.basis).orthonormalized()
	skel.set_bone_global_pose(bone_idx, sp)


func _probe_ground_below(foot_world_pos: Vector3, player_ground_y: float) -> Dictionary:
	var fallback: Dictionary = {"hit": false, "delta_y": 0.0, "normal": Vector3.UP}
	var world_3d: World3D = get_world_3d()
	if world_3d == null:
		return fallback
	var space: PhysicsDirectSpaceState3D = world_3d.direct_space_state
	if space == null:
		return fallback

	var from_pt: Vector3 = Vector3(foot_world_pos.x, player_ground_y + FOOT_RAY_UP_M, foot_world_pos.z)
	var to_pt: Vector3 = Vector3(foot_world_pos.x, player_ground_y - FOOT_RAY_DOWN_M, foot_world_pos.z)
	var query: PhysicsRayQueryParameters3D = PhysicsRayQueryParameters3D.create(from_pt, to_pt, GROUND_COLLISION_MASK)
	query.exclude = _exclude_rids
	query.hit_from_inside = false
	var hit: Dictionary = space.intersect_ray(query)
	if hit.is_empty():
		return fallback

	var hit_pos: Vector3 = _dict_vec3(hit, "position", Vector3(foot_world_pos.x, player_ground_y, foot_world_pos.z))
	var hit_nrm: Vector3 = _dict_vec3(hit, "normal", Vector3.UP)
	if hit_nrm.y < 0.35:
		return fallback
	return {
		"hit": true,
		"delta_y": hit_pos.y - player_ground_y,
		"normal": hit_nrm.normalized(),
	}


func _resolve_bones(skel: Skeleton3D) -> void:
	_bones_resolved = true
	_idx_hips = _find_mixamo_bone(skel, "Hips")
	_idx_spine = _find_mixamo_bone(skel, "Spine")
	_idx_spine1 = _find_mixamo_bone(skel, "Spine1")
	_idx_l_up = _find_mixamo_bone(skel, "LeftUpLeg")
	_idx_l_leg = _find_mixamo_bone(skel, "LeftLeg")
	_idx_l_foot = _find_mixamo_bone(skel, "LeftFoot")
	_idx_r_up = _find_mixamo_bone(skel, "RightUpLeg")
	_idx_r_leg = _find_mixamo_bone(skel, "RightLeg")
	_idx_r_foot = _find_mixamo_bone(skel, "RightFoot")

	if _idx_l_up >= 0 and _idx_l_leg >= 0 and _idx_l_foot >= 0:
		var lu: Vector3 = skel.get_bone_global_rest(_idx_l_up).origin
		var ll: Vector3 = skel.get_bone_global_rest(_idx_l_leg).origin
		var lf: Vector3 = skel.get_bone_global_rest(_idx_l_foot).origin
		_l_thigh_len = maxf(0.15, lu.distance_to(ll))
		_l_shin_len = maxf(0.15, ll.distance_to(lf))
		_l_rest_ankle_y = maxf(0.05, lf.y)

	if _idx_r_up >= 0 and _idx_r_leg >= 0 and _idx_r_foot >= 0:
		var ru: Vector3 = skel.get_bone_global_rest(_idx_r_up).origin
		var rl: Vector3 = skel.get_bone_global_rest(_idx_r_leg).origin
		var rf: Vector3 = skel.get_bone_global_rest(_idx_r_foot).origin
		_r_thigh_len = maxf(0.15, ru.distance_to(rl))
		_r_shin_len = maxf(0.15, rl.distance_to(rf))
		_r_rest_ankle_y = maxf(0.05, rf.y)


static func _find_mixamo_bone(skel: Skeleton3D, short_name: String) -> int:
	for prefix: String in ["mixamorig_", "mixamorig:", ""]:
		var idx: int = skel.find_bone(prefix + short_name)
		if idx >= 0:
			return idx
	return -1


static func _dict_float(d: Dictionary, key: String, fallback: float) -> float:
	if d.has(key):
		var v: Variant = d[key]
		if v is float:
			var f: float = v
			return f
		if v is int:
			var i: int = v
			return float(i)
	return fallback


static func _dict_vec3(d: Dictionary, key: String, fallback: Vector3) -> Vector3:
	if d.has(key):
		var v: Variant = d[key]
		if v is Vector3:
			var out: Vector3 = v
			return out
	return fallback
