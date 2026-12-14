class_name SurfaceProfile
extends Resource

@export var surface_id: StringName = &"DRY_BASALT"
@export_range(0.1, 1.2) var speed_multiplier: float = 1.0
@export var accel_rate: float = 36.0
@export var release_damping: float = 28.0
@export var lateral_grip: float = 1.0
@export var sink_offset_m: float = 0.0
@export var scree_slip_threshold_deg: float = 90.0
@export var scree_slip_accel: float = 0.0
@export var exertion_rate_mult: float = 1.0
@export var evade_distance_mult: float = 1.0
@export var allow_breadcrumb_save: bool = true
@export var is_lethal_hazard: bool = false
@export var footstep_bank: Array[AudioStream] = []
