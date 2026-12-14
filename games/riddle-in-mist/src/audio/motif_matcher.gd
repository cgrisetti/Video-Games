class_name MotifMatcher
extends RefCounted

## Story-first ring-buffer directional Tap/Hold motif matcher (SPEC.md §5.2, TECH_DESIGN.md §4.1).
## Tracks the last 8 strums, scales inter-note phrasing gaps via DifficultyConfig, supports
## 4-dir (M0-M2) and 8-dir (M3+) motifs, and damps cleanly with zero cooldown lockout.

const BUFFER_CAPACITY: int = 8
const DEFAULT_MIN_GAP_SEC: float = 0.12
const DEFAULT_MAX_GAP_SEC: float = 2.2
const GAP_EPSILON_SEC: float = 0.0001


class StrumEntry:
	var direction: MotifDefinition.NoteDirection = MotifDefinition.NoteDirection.NORTH
	var is_hold: bool = false
	var timestamp_sec: float = 0.0

	func _init(
		p_direction: MotifDefinition.NoteDirection = MotifDefinition.NoteDirection.NORTH,
		p_is_hold: bool = false,
		p_timestamp_sec: float = 0.0
	) -> void:
		direction = p_direction
		is_hold = p_is_hold
		timestamp_sec = p_timestamp_sec


class MatchOutcome:
	var matched: bool = false
	var matched_motif_id: StringName = &""
	var progress_motif_id: StringName = &""
	var matched_count: int = 0
	var total_count: int = 0
	var damped: bool = false


var eight_dir_enabled: bool = true
var active_motif_id: StringName = &""

var _motifs: Array[MotifDefinition] = []
var _buffer: Array[StrumEntry] = []


static func direction_from_string_name(dir_id: StringName) -> MotifDefinition.NoteDirection:
	var normalized: String = String(dir_id).strip_edges().to_upper()
	match normalized:
		"NORTH", "N":
			return MotifDefinition.NoteDirection.NORTH
		"EAST", "E":
			return MotifDefinition.NoteDirection.EAST
		"SOUTH", "S":
			return MotifDefinition.NoteDirection.SOUTH
		"WEST", "W":
			return MotifDefinition.NoteDirection.WEST
		"NE", "NORTHEAST":
			return MotifDefinition.NoteDirection.NE
		"SE", "SOUTHEAST":
			return MotifDefinition.NoteDirection.SE
		"SW", "SOUTHWEST":
			return MotifDefinition.NoteDirection.SW
		"NW", "NORTHWEST":
			return MotifDefinition.NoteDirection.NW
	return MotifDefinition.NoteDirection.NORTH


static func string_name_from_direction(dir: MotifDefinition.NoteDirection) -> StringName:
	match dir:
		MotifDefinition.NoteDirection.NORTH:
			return &"NORTH"
		MotifDefinition.NoteDirection.EAST:
			return &"EAST"
		MotifDefinition.NoteDirection.SOUTH:
			return &"SOUTH"
		MotifDefinition.NoteDirection.WEST:
			return &"WEST"
		MotifDefinition.NoteDirection.NE:
			return &"NE"
		MotifDefinition.NoteDirection.SE:
			return &"SE"
		MotifDefinition.NoteDirection.SW:
			return &"SW"
		MotifDefinition.NoteDirection.NW:
			return &"NW"
	return &"NORTH"


static func is_diagonal_direction(dir: MotifDefinition.NoteDirection) -> bool:
	return (
		dir == MotifDefinition.NoteDirection.NE
		or dir == MotifDefinition.NoteDirection.SE
		or dir == MotifDefinition.NoteDirection.SW
		or dir == MotifDefinition.NoteDirection.NW
	)


func register_motif(motif: MotifDefinition) -> void:
	if motif == null or not motif.is_valid_sequence():
		return
	for i: int in range(_motifs.size()):
		if _motifs[i].motif_id == motif.motif_id and motif.motif_id != &"":
			_motifs[i] = motif
			return
	_motifs.append(motif)


func clear_motifs() -> void:
	_motifs.clear()


func clear_buffer() -> void:
	_buffer.clear()


func get_buffer_size() -> int:
	return _buffer.size()


func get_registered_motifs() -> Array[MotifDefinition]:
	return _motifs.duplicate()


func push_strum(
	direction: MotifDefinition.NoteDirection,
	is_hold: bool,
	timestamp_sec: float,
	difficulty: DifficultyConfig
) -> MatchOutcome:
	var min_gap: float = difficulty.min_strum_gap_sec if difficulty != null else DEFAULT_MIN_GAP_SEC
	var max_gap: float = difficulty.max_strum_gap_sec if difficulty != null else DEFAULT_MAX_GAP_SEC

	var entry: StrumEntry = StrumEntry.new(direction, is_hold, timestamp_sec)
	_buffer.append(entry)
	while _buffer.size() > BUFFER_CAPACITY:
		_buffer.remove_at(0)

	var outcome: MatchOutcome = MatchOutcome.new()
	var eligible: Array[MotifDefinition] = _collect_eligible_motifs()
	if eligible.is_empty():
		return outcome

	# Build trailing contiguous phrase whose consecutive inter-note gaps lie inside [min_gap, max_gap].
	# If the gap from the previous strum exceeds max_gap (or is below min_gap), the newest strum
	# cleanly starts a fresh phrase of length 1.
	var phrase_start: int = _buffer.size() - 1
	while phrase_start > 0:
		var gap: float = _buffer[phrase_start].timestamp_sec - _buffer[phrase_start - 1].timestamp_sec
		if gap + GAP_EPSILON_SEC >= min_gap and gap - GAP_EPSILON_SEC <= max_gap:
			phrase_start -= 1
		else:
			break

	var phrase_len: int = _buffer.size() - phrase_start

	# 1. Check for a complete motif match on any trailing suffix of the contiguous phrase.
	var best_complete: MotifDefinition = null
	for motif: MotifDefinition in eligible:
		var note_count: int = motif.notes.size()
		if note_count > phrase_len:
			continue
		var suffix_start: int = _buffer.size() - note_count
		if _matches_motif_prefix(motif, suffix_start, note_count):
			if _is_better_candidate(motif, note_count, best_complete, best_complete.notes.size() if best_complete != null else 0):
				best_complete = motif

	if best_complete != null:
		outcome.matched = true
		outcome.matched_motif_id = best_complete.motif_id
		outcome.progress_motif_id = best_complete.motif_id
		outcome.matched_count = best_complete.notes.size()
		outcome.total_count = best_complete.notes.size()
		outcome.damped = false
		clear_buffer()
		return outcome

	# 2. Check for the longest matching partial prefix (1..N-1) across trailing suffixes of the phrase.
	# If an in-progress phrase broke on this strum, a suffix of length 1 (the newest note alone)
	# may still cleanly start a valid motif; otherwise emit damped with zero cooldown lockout.
	var best_prefix_motif: MotifDefinition = null
	var best_prefix_len: int = 0

	for motif: MotifDefinition in eligible:
		var max_prefix: int = mini(phrase_len, motif.notes.size() - 1)
		var candidate_len: int = max_prefix
		while candidate_len >= 1:
			var suffix_start: int = _buffer.size() - candidate_len
			if _matches_motif_prefix(motif, suffix_start, candidate_len):
				if _is_better_candidate(motif, candidate_len, best_prefix_motif, best_prefix_len):
					best_prefix_motif = motif
					best_prefix_len = candidate_len
				break
			candidate_len -= 1

	if best_prefix_motif != null and best_prefix_len > 0:
		outcome.matched = false
		outcome.progress_motif_id = best_prefix_motif.motif_id
		outcome.matched_count = best_prefix_len
		outcome.total_count = best_prefix_motif.notes.size()
		outcome.damped = false
		return outcome

	# 3. Wrong direction or Tap/Hold mismatch that starts no registered motif -> soft damp + immediate reset.
	outcome.matched = false
	outcome.damped = true
	clear_buffer()
	return outcome


func _collect_eligible_motifs() -> Array[MotifDefinition]:
	var result: Array[MotifDefinition] = []
	for motif: MotifDefinition in _motifs:
		if _is_motif_eligible(motif):
			result.append(motif)
	return result


func _is_motif_eligible(motif: MotifDefinition) -> bool:
	if motif == null or not motif.is_valid_sequence():
		return false
	if motif.requires_eight_dir and not eight_dir_enabled:
		return false
	if not motif.requires_eight_dir and _motif_uses_diagonals(motif):
		return false
	return true


func _motif_uses_diagonals(motif: MotifDefinition) -> bool:
	for dir: MotifDefinition.NoteDirection in motif.notes:
		if is_diagonal_direction(dir):
			return true
	return false


func _matches_motif_prefix(motif: MotifDefinition, buffer_start: int, length: int) -> bool:
	if buffer_start < 0 or buffer_start + length > _buffer.size():
		return false
	if length <= 0 or length > motif.notes.size():
		return false
	for i: int in range(length):
		var entry: StrumEntry = _buffer[buffer_start + i]
		if entry.direction != motif.notes[i]:
			return false
		if entry.is_hold != motif.note_holds[i]:
			return false
	return true


func _is_better_candidate(
	candidate: MotifDefinition,
	candidate_len: int,
	current: MotifDefinition,
	current_len: int
) -> bool:
	if current == null:
		return true
	if candidate_len != current_len:
		return candidate_len > current_len
	if active_motif_id != &"":
		var cand_active: bool = candidate.motif_id == active_motif_id
		var curr_active: bool = current.motif_id == active_motif_id
		if cand_active != curr_active:
			return cand_active
	return false
