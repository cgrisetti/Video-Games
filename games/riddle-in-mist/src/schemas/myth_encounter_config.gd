class_name MythEncounterConfig
extends Resource

@export var myth_id: StringName = &"kelpie_loch_mor"
@export var domain_id: StringName = &"loch_mor"
@export var threshold_cairn_id: StringName = &"cairn_loch_mor_south"
@export var calling_motif: MotifDefinition = null
@export var unbinding_motif: MotifDefinition = null
@export var required_tool_item_id: StringName = &"rowan_ash_waxed_cord"
@export var failure_clue_entry_id: StringName = &"clue_pulled_under"
@export var surge_base_water_y: float = 0.0
@export var surge_peak_water_y: float = 1.15
@export var surge_wave_duration_sec: float = 9.0
@export var lull_approach_duration_sec: float = 10.5
@export var guided_tool_range_m: float = 6.5
@export var max_forgiveness_tier: int = 3
@export var forgiveness_tier_multipliers: Array[float] = [0.60, 0.72, 0.85, 1.0]
