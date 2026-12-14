extends SceneTree

## Headless CLI runner for the ADR-005 / M2_ART_BIBLE.md .glb import contract gate.
## Run via: ./scripts/validate_glb.sh [res://assets/models]

func _init() -> void:
	var target_dir: String = "res://assets/models"
	for arg: String in OS.get_cmdline_user_args():
		if arg.begins_with("--dir="):
			target_dir = arg.substr("--dir=".length())

	var paths: Array[String] = GlbContractValidator.discover_model_paths(target_dir)
	if paths.is_empty():
		print("[GlbContractValidator] PASS: 0 .glb/.gltf models found under %s (contract gate armed for M2)." % target_dir)
		quit(0)
		return

	var failures: int = 0
	for res_path: String in paths:
		var hero: bool = GlbContractValidator.is_hero_asset_path(res_path)
		var res: GlbContractValidator.ValidationResult = GlbContractValidator.validate_model_file(res_path, hero)
		var tag: String = "PASS" if res.passed else "FAIL"
		print(
			"[%s] %s (%s | meshes=%d, mats=%d, max_tex=%dpx, min_y=%.3fm, size=%.2fx%.2fx%.2fm)" % [
				tag,
				res.asset_path,
				"hero" if hero else "prop",
				res.mesh_count,
				res.material_count,
				res.max_texture_px,
				res.bounds_min_y,
				res.bounds_size.x,
				res.bounds_size.y,
				res.bounds_size.z,
			]
		)
		for err: String in res.errors:
			printerr("    ERROR: %s" % err)
		if not res.passed:
			failures += 1

	if failures > 0:
		printerr("[GlbContractValidator] FAIL: %d/%d models violated ADR-005 contract." % [failures, paths.size()])
		quit(1)
		return

	print("[GlbContractValidator] PASS: %d/%d models passed ADR-005 contract." % [paths.size(), paths.size()])
	quit(0)
