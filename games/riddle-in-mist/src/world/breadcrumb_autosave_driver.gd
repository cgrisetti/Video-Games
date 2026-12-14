class_name BreadcrumbAutosaveDriver
extends Node

## Periodic 90.0-120.0 s Tier 3 dynamic dry-ground breadcrumb driver (ADR-012, SPEC.md §6.4).
## Preserves readiness at the effective interval when a write is rejected on unsafe ground
## so it retries immediately once the player returns to safe, dry, flat terrain.

const MIN_INTERVAL_SEC: float = 90.0
const MAX_INTERVAL_SEC: float = 120.0

@export_range(90.0, 120.0) var save_interval_sec: float = 95.0
@export var enabled: bool = true

var elapsed_sec: float = 0.0
var writes_attempted: int = 0
var writes_succeeded: int = 0

var _player: PlayerController = null
var _surface_provider: SurfaceQueryProvider = null


func bind_sources(player_node: PlayerController, surface_provider: SurfaceQueryProvider) -> void:
	_player = player_node
	_surface_provider = surface_provider


func reset_timer() -> void:
	elapsed_sec = 0.0


func step_driver(
	delta: float,
	is_on_floor: bool,
	surface_profile: SurfaceProfile,
	slope_deg: float,
	is_in_active_hazard: bool,
	is_submerged: bool,
	player_pos: Vector3,
	yaw_rad: float
) -> bool:
	if not enabled:
		return false

	elapsed_sec += maxf(0.0, delta)
	var effective_interval: float = clampf(save_interval_sec, MIN_INTERVAL_SEC, MAX_INTERVAL_SEC)
	if elapsed_sec < effective_interval:
		return false

	writes_attempted += 1
	var written: bool = SaveCoordinator.try_write_breadcrumb(
		player_pos,
		yaw_rad,
		is_on_floor,
		surface_profile,
		slope_deg,
		is_in_active_hazard,
		is_submerged
	)
	if written:
		elapsed_sec = 0.0
		writes_succeeded += 1
		return true

	# Hold readiness at the interval boundary so the next safe frame writes immediately.
	elapsed_sec = effective_interval
	return false


func _physics_process(delta: float) -> void:
	if not enabled or _player == null:
		return

	var is_on_floor: bool = _player.is_on_floor()
	var surface_res: SurfaceQueryResult = null
	if _surface_provider != null:
		var exclude_rids: Array[RID] = [_player.get_rid()]
		surface_res = _surface_provider.query_foot_surface(_player.global_position, exclude_rids)
	else:
		surface_res = _player.current_surface

	var surface_profile: SurfaceProfile = null
	var slope_deg: float = 0.0
	var is_submerged: bool = false
	if surface_res != null:
		surface_profile = surface_res.profile
		slope_deg = surface_res.slope_deg
		is_submerged = surface_res.is_submerged

	if is_on_floor:
		var floor_normal: Vector3 = _player.get_floor_normal()
		if floor_normal.length_squared() > 0.0001:
			slope_deg = rad_to_deg(floor_normal.angle_to(Vector3.UP))

	var yaw_rad: float = (
		_player.camera_controller.get_movement_yaw()
		if _player.camera_controller != null
		else _player.rotation.y
	)
	var _written: bool = step_driver(
		delta,
		is_on_floor,
		surface_profile,
		slope_deg,
		WorldState.is_in_hazard,
		is_submerged,
		_player.global_position,
		yaw_rad
	)
