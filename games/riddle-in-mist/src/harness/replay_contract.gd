class_name ReplayContract
extends RefCounted

## Pure deterministic data containers, sky/cliff framing measurement, and M0 assertion evaluator
## shared directly between Layer 2 ReplayRunner and Layer 1 headless GUT tests (ADR-006, TECH_DESIGN.md §7.2).

const SCHEMA_VERSION: int = 1


class ReplayKeyframeSpec:
	var label: String = ""
	var filename: String = ""
	var description: String = ""

	func _init(p_label: String = "", p_filename: String = "", p_desc: String = "") -> void:
		label = p_label
		filename = p_filename
		description = p_desc


class TelemetrySample:
	var tick: int = 0
	var player_pos: Vector3 = Vector3.ZERO
	var speed_mps: float = 0.0
	var surface_id: StringName = &"DRY_BASALT"
	var sink_offset_m: float = 0.0
	var camera_state: StringName = &"WAYFARER_OTS"
	var yaw_deg: float = 0.0
	var fov_deg: float = 70.0
	var arm_length: float = 3.8
	var dither_alpha: float = 1.0
	var fog_depth_begin: float = 10.0
	var fog_depth_end: float = 75.0
	var logged_clues: int = 0
	var frame_time_ms: float = 16.67

	func to_dict() -> Dictionary:
		return {
			"tick": tick,
			"player_pos": [snappedf(player_pos.x, 0.001), snappedf(player_pos.y, 0.001), snappedf(player_pos.z, 0.001)],
			"speed_mps": snappedf(speed_mps, 0.001),
			"surface_id": String(surface_id),
			"sink_offset_m": snappedf(sink_offset_m, 0.001),
			"camera_state": String(camera_state),
			"yaw_deg": snappedf(yaw_deg, 0.01),
			"fov_deg": snappedf(fov_deg, 0.01),
			"arm_length": snappedf(arm_length, 0.001),
			"dither_alpha": snappedf(dither_alpha, 0.001),
			"fog_depth_begin": snappedf(fog_depth_begin, 0.01),
			"fog_depth_end": snappedf(fog_depth_end, 0.01),
			"logged_clues": logged_clues,
			"frame_time_ms": snappedf(frame_time_ms, 0.01),
		}


class AssertionResult:
	var name: String = ""
	var passed: bool = false
	var expected: String = ""
	var actual: String = ""

	func _init(p_name: String, p_passed: bool, p_expected: String, p_actual: String) -> void:
		name = p_name
		passed = p_passed
		expected = p_expected
		actual = p_actual

	func to_dict() -> Dictionary:
		return {
			"name": name,
			"passed": passed,
			"expected": expected,
			"actual": actual,
		}


## Computes both the projected ridge-lip screen-Y fraction and the rendered upper-frame
## sky/distant-cliff pixel share from the captured viewport Image.
static func compute_sky_and_cliff_ratio(img: Image, lip_screen_y_ratio: float) -> Dictionary:
	var clamped_lip: float = clampf(lip_screen_y_ratio, 0.0, 1.0)
	var rendered_sky_cliff_share: float = clamped_lip
	var upper_cool_share: float = 0.0

	if img != null and img.get_width() > 0 and img.get_height() > 0:
		var w: int = img.get_width()
		var h: int = img.get_height()
		var step_x: int = maxi(1, w / 80)
		var step_y: int = maxi(1, h / 50)
		var total_samples: int = 0
		var sky_or_cliff_samples: int = 0
		var upper_samples: int = 0
		var upper_cool_samples: int = 0
		var lip_row: int = int(roundf(clamped_lip * float(h)))

		for y: int in range(0, h, step_y):
			for x: int in range(0, w, step_x):
				var c: Color = img.get_pixel(x, y)
				total_samples += 1
				# Overcast Romantic sky + misty distant crags are cool-tinted (b >= r - 0.02)
				var is_cool_vista: bool = c.b >= (c.r - 0.02)
				if y < lip_row:
					upper_samples += 1
					if is_cool_vista:
						upper_cool_samples += 1
						sky_or_cliff_samples += 1
				elif is_cool_vista and c.b > (c.r + 0.05) and c.get_luminance() > 0.58:
					# Open bright sky peeking beside ridge flanks
					sky_or_cliff_samples += 1

		if total_samples > 0:
			rendered_sky_cliff_share = float(sky_or_cliff_samples) / float(total_samples)
		if upper_samples > 0:
			upper_cool_share = float(upper_cool_samples) / float(upper_samples)

	return {
		"lip_screen_y_ratio": snappedf(clamped_lip, 0.001),
		"rendered_sky_cliff_ratio": snappedf(rendered_sky_cliff_share, 0.001),
		"upper_cool_vista_share": snappedf(upper_cool_share, 0.001),
	}


## Pure deterministic M0 Layer 2 contract evaluator (SPEC.md §7, TECH_DESIGN.md §7.2).
static func evaluate_m0_assertions(summary: Dictionary) -> Array[AssertionResult]:
	var results: Array[AssertionResult] = []

	var basalt_speed: float = _read_float(summary, "dry_basalt_120ms_speed", 0.0)
	results.append(AssertionResult.new(
		"dry_basalt_120ms_ramp",
		basalt_speed >= 3.10,
		">= 3.10 m/s within 120ms on DRY_BASALT",
		"%.3f m/s" % basalt_speed
	))

	var ridge_state: String = _read_string(summary, "ridge_camera_state", "")
	results.append(AssertionResult.new(
		"ridge_vista_state",
		ridge_state == "RIDGE_VISTA",
		"RIDGE_VISTA",
		ridge_state
	))

	var yaw_drift: float = absf(_read_float(summary, "ridge_yaw_drift_deg", 999.0))
	results.append(AssertionResult.new(
		"ridge_zero_yaw_hijack",
		yaw_drift < 0.5,
		"< 0.50 deg yaw drift",
		"%.3f deg" % yaw_drift
	))

	var sky_ratio: float = _read_float(summary, "ridge_sky_cliff_ratio", 0.0)
	results.append(AssertionResult.new(
		"ridge_sky_cliff_ratio",
		sky_ratio >= 0.65 and sky_ratio <= 0.70,
		"0.65..0.70 (65-70% sky/cliff)",
		"%.3f" % sky_ratio
	))

	var gaze_state: String = _read_string(summary, "gaze_camera_state", "")
	results.append(AssertionResult.new(
		"gaze_camera_state",
		gaze_state == "LISTENING_GAZE",
		"LISTENING_GAZE",
		gaze_state
	))

	var gaze_fov: float = _read_float(summary, "gaze_fov_deg", 70.0)
	results.append(AssertionResult.new(
		"gaze_fov_narrowed",
		gaze_fov <= 49.0,
		"<= 49.0 deg",
		"%.2f deg" % gaze_fov
	))

	var fog_begin_delta: float = _read_float(summary, "gaze_fog_begin_delta", 0.0)
	results.append(AssertionResult.new(
		"gaze_near_fog_shift",
		fog_begin_delta >= 4.0 and fog_begin_delta <= 6.0,
		"+4.0..+6.0 m near-fog shift",
		"%+.2f m" % fog_begin_delta
	))

	var fog_end_delta: float = absf(_read_float(summary, "gaze_fog_end_delta", 999.0))
	results.append(AssertionResult.new(
		"gaze_far_fog_locked",
		fog_end_delta < 0.001,
		"0.000 m delta (far-fog strictly intact)",
		"%.4f m" % fog_end_delta
	))

	var clue_logged: bool = _read_bool(summary, "gaze_clue_logged", false)
	results.append(AssertionResult.new(
		"gaze_clue_logged",
		clue_logged,
		"true",
		str(clue_logged)
	))

	var croft_state: String = _read_string(summary, "croft_camera_state", "")
	results.append(AssertionResult.new(
		"croft_hearth_interior_state",
		croft_state == "HEARTH_INTERIOR",
		"HEARTH_INTERIOR",
		croft_state
	))

	var croft_arm: float = _read_float(summary, "croft_arm_length", 3.8)
	var croft_dither: float = _read_float(summary, "croft_dither_alpha", 1.0)
	var expected_dither: float = CameraRigMath.compute_dither_alpha(croft_arm)
	var dither_ok: bool = croft_arm < 0.65 and croft_dither < 0.99 and absf(croft_dither - expected_dither) <= 0.02
	results.append(AssertionResult.new(
		"croft_arm_and_dither",
		dither_ok,
		"arm < 0.65m and dither < 0.99 matching curve",
		"arm=%.3fm, dither=%.3f (expected %.3f)" % [croft_arm, croft_dither, expected_dither]
	))

	var mire_surface: String = _read_string(summary, "mire_surface_id", "")
	var mire_speed: float = _read_float(summary, "mire_speed_mps", 99.0)
	var mire_sink: float = _read_float(summary, "mire_sink_offset_m", 0.0)
	var mire_before_lethal: bool = _read_bool(summary, "mire_detected_before_lethal", false)
	var mire_ok: bool = (
		mire_surface == "MIRE_MARGIN"
		and mire_speed <= 1.60
		and mire_sink >= 0.14
		and mire_before_lethal
	)
	results.append(AssertionResult.new(
		"mire_margin_decel_and_sink",
		mire_ok,
		"MIRE_MARGIN before lethal, speed <= 1.60 m/s, sink >= 0.14m",
		"surface=%s, speed=%.3f m/s, sink=%.3fm, before_lethal=%s" % [mire_surface, mire_speed, mire_sink, str(mire_before_lethal)]
	))

	return results


## Pure deterministic M1.3 Loch Mór Layer 2 contract evaluator (SPEC.md §6-7, TECH_DESIGN.md §7.2).
static func evaluate_m1_assertions(summary: Dictionary) -> Array[AssertionResult]:
	var results: Array[AssertionResult] = []

	var ridge_state: String = _read_string(summary, "ridge_camera_state", "")
	results.append(AssertionResult.new(
		"m1_ridge_vista_state",
		ridge_state == "RIDGE_VISTA",
		"RIDGE_VISTA",
		ridge_state
	))

	var yaw_drift: float = absf(_read_float(summary, "ridge_yaw_drift_deg", 999.0))
	results.append(AssertionResult.new(
		"m1_ridge_zero_yaw_hijack",
		yaw_drift < 0.5,
		"< 0.50 deg yaw drift",
		"%.3f deg" % yaw_drift
	))

	var sky_ratio: float = _read_float(summary, "ridge_sky_cliff_ratio", 0.0)
	results.append(AssertionResult.new(
		"m1_ridge_sky_cliff_ratio",
		sky_ratio >= 0.65 and sky_ratio <= 0.70,
		"0.65..0.70 (65-70% sky/cliff)",
		"%.3f" % sky_ratio
	))

	var all_clues: bool = _read_bool(summary, "all_three_clues_logged", false)
	results.append(AssertionResult.new(
		"m1_all_three_clues_logged",
		all_clues,
		"true (sheep_line, backwards_tracks, star_water)",
		str(all_clues)
	))

	var rec_sec: float = _read_float(summary, "threshold_recovery_sec", 999.0)
	var rec_clue: bool = _read_bool(summary, "failure_clue_kept", false)
	var rec_chill: bool = _read_bool(summary, "recovery_chilled_active", false)
	var rec_refund: bool = _read_bool(summary, "recovery_cord_refunded", false)
	results.append(AssertionResult.new(
		"m1_threshold_recovery_contract",
		rec_sec > 0.0 and rec_sec <= 10.0 and rec_clue and rec_chill and rec_refund,
		"<= 10.0s (<30s), clue kept, chilled, cord refunded",
		"%.2fs, clue=%s, chilled=%s, refunded=%s" % [rec_sec, str(rec_clue), str(rec_chill), str(rec_refund)]
	))

	var craft_ok: bool = _read_bool(summary, "hearth_craft_mastered", false) and _read_bool(summary, "hearth_cleared_chilled", false)
	results.append(AssertionResult.new(
		"m1_hearth_craft_and_clear_chilled",
		craft_ok,
		"recipe mastered & chilled cleared",
		"mastered=%s, cleared_chilled=%s" % [
			str(_read_bool(summary, "hearth_craft_mastered", false)),
			str(_read_bool(summary, "hearth_cleared_chilled", false)),
		]
	))

	var qb_ratio: float = _read_float(summary, "quick_bookmark_width_ratio", 1.0)
	var plan_linked: bool = _read_bool(summary, "fireside_plan_linked", false)
	results.append(AssertionResult.new(
		"m1_folio_800p_and_fireside_plan",
		qb_ratio > 0.0 and qb_ratio <= 0.25 and plan_linked,
		"quick_bookmark <= 0.25 viewport & fireside_plan_linked",
		"qb_ratio=%.3f, linked=%s" % [qb_ratio, str(plan_linked)]
	))

	var lower_surf: String = _read_string(summary, "lower_rim_surface_at_peak", "")
	var upper_surf: String = _read_string(summary, "upper_shelf_surface_at_peak", "")
	results.append(AssertionResult.new(
		"m1_surge_promontory_flood_split",
		lower_surf == "SURGE_FLOODED" and upper_surf == "DRY_BASALT",
		"Lower=SURGE_FLOODED, Upper=DRY_BASALT",
		"Lower=%s, Upper=%s" % [lower_surf, upper_surf]
	))

	var tier_after: int = int(roundf(_read_float(summary, "forgiveness_tier_after_expiry", -1.0)))
	var evaded: bool = _read_bool(summary, "shockwave_evaded", false)
	var glamour_kept: bool = _read_bool(summary, "glamour_preserved_after_backlash", false)
	results.append(AssertionResult.new(
		"m1_shockwave_evade_and_forgiveness_tier",
		tier_after == 2 and evaded and glamour_kept,
		"tier=2, evaded=true, glamour_preserved=true",
		"tier=%d, evaded=%s, glamour=%s" % [tier_after, str(evaded), str(glamour_kept)]
	))

	var resolved: bool = _read_bool(summary, "domain_resolved", false)
	var milestone_ok: bool = _read_bool(summary, "resolved_milestone_saved", false)
	var resolved_state: String = _read_string(summary, "resolved_state", "")
	results.append(AssertionResult.new(
		"m1_resolved_glen_and_milestone_save",
		resolved and milestone_ok and resolved_state == "RESOLVED_GLEN",
		"RESOLVED_GLEN + domain_resolved + milestone saved",
		"state=%s, resolved=%s, milestone=%s" % [resolved_state, str(resolved), str(milestone_ok)]
	))

	return results


static func all_passed(results: Array[AssertionResult]) -> bool:
	if results.is_empty():
		return false
	for r: AssertionResult in results:
		if not r.passed:
			return false
	return true


static func _read_float(dict: Dictionary, key: String, fallback: float) -> float:
	if dict.has(key):
		var v: Variant = dict[key]
		if v is float:
			return v
		if v is int:
			var iv: int = v
			return float(iv)
	return fallback


static func _read_string(dict: Dictionary, key: String, fallback: String) -> String:
	if dict.has(key):
		var v: Variant = dict[key]
		if v is String:
			return v
		if v is StringName:
			var sn: StringName = v
			return String(sn)
	return fallback


static func _read_bool(dict: Dictionary, key: String, fallback: bool) -> bool:
	if dict.has(key):
		var v: Variant = dict[key]
		if v is bool:
			return v
	return fallback
