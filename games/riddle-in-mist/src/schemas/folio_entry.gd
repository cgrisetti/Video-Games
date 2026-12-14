class_name FolioEntry
extends Resource

enum Category { OBSERVATION, HEARTH_CRAFT, MOTIF, FAILURE_SKETCH, FOLK_VERSE }

@export var entry_id: StringName = &""
@export var domain_id: StringName = &"loch_mor"
@export var category: Category = Category.OBSERVATION
@export var title: String = ""
@export_multiline var prose_body: String = ""
@export var quick_page_summary: String = ""
@export var margin_note: String = ""
@export var sketch_texture: Texture2D = null
@export var linked_entry_ids: Array[StringName] = []
@export_multiline var linked_marginalia_note: String = ""
