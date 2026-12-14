class_name SurfaceQueryResult
extends RefCounted

## Single-source-of-truth surface evaluation result (TECH_DESIGN.md §3.1).

var surface_id: StringName = &"DRY_BASALT"
var profile: SurfaceProfile = null
var normal: Vector3 = Vector3.UP
var slope_deg: float = 0.0
var is_submerged: bool = false
var is_mantleable: bool = false
var surge_velocity: Vector3 = Vector3.ZERO
