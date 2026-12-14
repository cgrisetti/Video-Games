class_name DifficultyConfig
extends Resource

@export var preset_id: StringName = &"wayfarer"
@export var display_name: String = "Wayfarer"
@export_range(2, 6) var max_vitality_hits: int = 3
@export var incoming_damage_mult: float = 1.0
@export var base_unbinding_window_sec: float = 10.5
@export var max_strum_gap_sec: float = 2.2
@export var min_strum_gap_sec: float = 0.12
@export_range(0.4, 1.0) var forgiveness_floor_ratio: float = 0.60
@export var surge_speed_mult: float = 1.0
