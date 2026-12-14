class_name HearthRecipeStep
extends Resource

@export var required_ingredient_id: StringName = &""
@export var instruction_line: String = ""
@export var crofter_whisper: String = ""
@export var min_heat_required: float = 0.0
@export var max_heat_allowed: float = 84.0
@export var wrong_order_failure_note: String = ""
@export var cold_failure_note: String = ""
@export var hot_failure_note: String = ""
