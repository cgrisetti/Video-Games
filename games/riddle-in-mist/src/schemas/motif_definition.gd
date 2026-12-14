class_name MotifDefinition
extends Resource

enum NoteDirection { NORTH, EAST, SOUTH, WEST, NE, SE, SW, NW }

@export var motif_id: StringName = &""
@export var display_title: String = ""
@export var notes: Array[NoteDirection] = []
@export var note_holds: Array[bool] = []
@export var hold_threshold_sec: float = 0.36
@export var requires_eight_dir: bool = false
@export var harmonic_response_bus: StringName = &"Instrument"
@export var resonance_stems: Array[AudioStream] = []
@export var charcoal_glyph_texture: Texture2D = null


func is_valid_sequence() -> bool:
	return notes.size() > 0 and note_holds.size() == notes.size()
