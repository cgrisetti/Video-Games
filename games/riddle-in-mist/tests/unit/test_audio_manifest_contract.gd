extends GutTest

const AUDIO_MANIFEST_PATH: String = "res://docs/AUDIO_MANIFEST.json"
const ALLOWED_STATUSES: Array[String] = ["procedural", "needed_m2", "authored_cc0", "recorded"]


func _v_str(d: Dictionary, k: String) -> String:
	var v: Variant = d.get(k, "")
	return v if v is String else ""


func _v_float(d: Dictionary, k: String, fallback: float = 0.0) -> float:
	var v: Variant = d.get(k, fallback)
	if v is float:
		return v
	if v is int:
		var iv: int = v
		return float(iv)
	return fallback


func test_audio_manifest_parses_and_matches_live_audio_bus_layout() -> void:
	assert_true(FileAccess.file_exists(AUDIO_MANIFEST_PATH), "docs/AUDIO_MANIFEST.json must exist")
	var raw: String = FileAccess.get_file_as_string(AUDIO_MANIFEST_PATH)
	var parsed: Variant = JSON.parse_string(raw)
	assert_true(parsed is Dictionary, "AUDIO_MANIFEST.json must parse as Dictionary")
	var manifest: Dictionary = parsed if parsed is Dictionary else {}

	# 1. Verify every declared bus exists in AudioServer with matching send routing
	var buses_v: Variant = manifest.get("buses", [])
	assert_true(buses_v is Array, "Manifest must list buses")
	var buses: Array = buses_v if buses_v is Array else []
	assert_gt(buses.size(), 0)

	for b_entry: Variant in buses:
		assert_true(b_entry is Dictionary)
		var b_dict: Dictionary = b_entry if b_entry is Dictionary else {}
		var b_name: String = _v_str(b_dict, "name")
		var b_send: String = _v_str(b_dict, "send")
		var b_idx: int = AudioServer.get_bus_index(b_name)
		assert_true(b_idx >= 0, "Audio bus '%s' must exist in default_bus_layout.tres" % b_name)
		if not b_send.is_empty():
			assert_eq(String(AudioServer.get_bus_send(b_idx)), b_send, "Bus '%s' must send to '%s'" % [b_name, b_send])

	# 2. Verify ChilledLowPass @ 2800Hz on AmbientWind & SpatialWorld, plus ReverbGlen reverb
	for chilled_bus: String in ["AmbientWind", "SpatialWorld"]:
		var idx: int = AudioServer.get_bus_index(chilled_bus)
		assert_true(idx >= 0)
		var has_lpf: bool = false
		for fx_i: int in range(AudioServer.get_bus_effect_count(idx)):
			var fx: AudioEffect = AudioServer.get_bus_effect(idx, fx_i)
			if fx is AudioEffectLowPassFilter:
				var lpf: AudioEffectLowPassFilter = fx as AudioEffectLowPassFilter
				assert_almost_eq(lpf.cutoff_hz, 2800.0, 1.0)
				has_lpf = true
		assert_true(has_lpf, "Bus '%s' must have 2800Hz ChilledLowPass effect" % chilled_bus)

	var rev_idx: int = AudioServer.get_bus_index("ReverbGlen")
	assert_true(rev_idx >= 0)
	var has_reverb: bool = false
	for fx_i: int in range(AudioServer.get_bus_effect_count(rev_idx)):
		if AudioServer.get_bus_effect(rev_idx, fx_i) is AudioEffectReverb:
			has_reverb = true
	assert_true(has_reverb, "ReverbGlen must have AudioEffectReverb")

	# 3. Verify every cue has unique ID, valid bus, valid status, sane LUFS, and existing file when authored
	var cues_v: Variant = manifest.get("cues", [])
	assert_true(cues_v is Array)
	var cues: Array = cues_v if cues_v is Array else []
	assert_gte(cues.size(), 15, "Audio manifest should track core M0-M2 cues")

	var seen_ids: Dictionary = {}
	for c_entry: Variant in cues:
		assert_true(c_entry is Dictionary)
		var cue: Dictionary = c_entry if c_entry is Dictionary else {}
		var cid: String = _v_str(cue, "cue_id")
		var bus: String = _v_str(cue, "bus")
		var status: String = _v_str(cue, "status")
		var lufs: float = _v_float(cue, "target_lufs", 0.0)
		var res_path: String = _v_str(cue, "res_path")

		assert_false(cid.is_empty(), "Cue must have non-empty cue_id")
		assert_false(seen_ids.has(cid), "Duplicate cue_id: %s" % cid)
		seen_ids[cid] = true
		assert_true(AudioServer.get_bus_index(bus) >= 0, "Cue '%s' references missing bus '%s'" % [cid, bus])
		assert_true(ALLOWED_STATUSES.has(status), "Cue '%s' has invalid status '%s'" % [cid, status])
		assert_true(lufs <= -10.0 and lufs >= -40.0, "Cue '%s' target_lufs %.1f outside sane mix range (-40..-10)" % [cid, lufs])

		if status == "authored_cc0" or status == "recorded":
			assert_false(res_path.is_empty(), "Authored cue '%s' must specify res_path" % cid)
			assert_true(ResourceLoader.exists(res_path), "Authored cue '%s' missing asset at %s" % [cid, res_path])
