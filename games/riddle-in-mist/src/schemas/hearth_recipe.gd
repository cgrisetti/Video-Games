class_name HearthRecipe
extends Resource

@export var recipe_id: StringName = &""
@export var output_item_id: StringName = &""
@export var display_name: String = ""
@export_multiline var guidebook_summary: String = ""
@export var is_mythic_tool: bool = true
@export var required_ingredients: Dictionary[StringName, int] = {}
@export var steps: Array[HearthRecipeStep] = []
@export var sweet_spot_min_heat: float = 52.0
@export var sweet_spot_max_heat: float = 84.0
@export var scorch_heat_threshold: float = 92.0
@export var cooling_rate_per_sec: float = 5.5
@export var bellows_heat_impulse: float = 16.0
@export var swift_craft_duration_sec: float = 3.0
