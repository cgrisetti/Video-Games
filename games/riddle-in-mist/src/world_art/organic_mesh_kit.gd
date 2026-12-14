class_name OrganicMeshKit
extends RefCounted

## Procedural organic geometry utilities for Look-Dev & M2 modular kit pieces
## (sculpted basalt boulders/slabs, multi-plane bent-normal foliage tufts, and
## gnarled wind-bent Caledonian Scots pine trunks). Strictly typed GDScript 2.0.


static func create_sculpted_rock_mesh(
	extents: Vector3,
	subdivisions: int,
	seed_val: int,
	flat_top_bias: float = 0.0
) -> ArrayMesh:
	var sphere := SphereMesh.new()
	sphere.radius = 1.0
	sphere.height = 2.0
	sphere.radial_segments = maxi(12, subdivisions * 2)
	sphere.rings = maxi(8, subdivisions)

	var mdt := MeshDataTool.new()
	var base_mesh := ArrayMesh.new()
	base_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, sphere.get_mesh_arrays())
	var err: Error = mdt.create_from_surface(base_mesh, 0)
	if err != OK:
		return base_mesh

	var noise_macro := FastNoiseLite.new()
	noise_macro.seed = seed_val
	noise_macro.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	noise_macro.frequency = 1.35
	noise_macro.fractal_octaves = 3

	var noise_ledge := FastNoiseLite.new()
	noise_ledge.seed = seed_val + 97
	noise_ledge.noise_type = FastNoiseLite.TYPE_CELLULAR
	noise_ledge.frequency = 1.85
	noise_ledge.cellular_return_type = FastNoiseLite.RETURN_DISTANCE2_SUB

	for i: int in range(mdt.get_vertex_count()):
		var v: Vector3 = mdt.get_vertex(i)
		var n1: float = noise_macro.get_noise_3dv(v)
		var n2: float = noise_ledge.get_noise_3dv(v * 1.4)
		var disp: float = 1.0 + n1 * 0.24 + (n2 - 0.35) * 0.14
		var p := Vector3(v.x * extents.x * disp, v.y * extents.y * disp, v.z * extents.z * disp)
		# Optional stepped basalt slab flattening on the upper walkable face
		if flat_top_bias > 0.0 and v.y > 0.15:
			var top_target: float = extents.y * (0.94 + n1 * 0.08)
			var t: float = clampf((v.y - 0.15) / 0.85, 0.0, 1.0) * flat_top_bias
			p.y = lerpf(p.y, top_target, t)
		# Flatten underside slightly so slabs anchor solidly into terrain
		if v.y < -0.55:
			p.y = maxf(p.y, -extents.y * 0.72)
		mdt.set_vertex(i, p)

	var out_mesh := ArrayMesh.new()
	mdt.commit_to_surface(out_mesh)

	var st := SurfaceTool.new()
	st.create_from(out_mesh, 0)
	st.generate_normals()
	st.generate_tangents()
	return st.commit()


static func create_foliage_tuft_mesh(
	width: float,
	height: float,
	planes: int = 3,
	outward_tilt_deg: float = 14.0
) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)

	var half_w: float = width * 0.5
	var tilt_rad: float = deg_to_rad(outward_tilt_deg)
	var mid_h: float = height * 0.52

	for i: int in range(planes):
		var angle: float = (PI / float(planes)) * float(i)
		var rot := Basis(Vector3.UP, angle)
		var tilt_dir := Vector3(sin(angle), 0.0, cos(angle)) * sin(tilt_rad) * height * 0.22

		# Two-row curved card (root -> mid -> tip) for graceful wind bend & parallax
		var b_l: Vector3 = rot * Vector3(-half_w, -0.05, 0.0)
		var b_r: Vector3 = rot * Vector3(half_w, -0.05, 0.0)
		var m_l: Vector3 = rot * Vector3(-half_w * 1.03, mid_h, 0.0) + tilt_dir * 0.35
		var m_r: Vector3 = rot * Vector3(half_w * 1.03, mid_h, 0.0) + tilt_dir * 0.35
		var t_l: Vector3 = rot * Vector3(-half_w * 0.96, height, 0.0) + tilt_dir
		var t_r: Vector3 = rot * Vector3(half_w * 0.96, height, 0.0) + tilt_dir

		var root_col := Color(0.42, 0.42, 0.42, 1.0)
		var mid_col := Color(0.78, 0.78, 0.78, 1.0)
		var tip_col := Color(1.0, 1.0, 1.0, 1.0)
		var n_base: Vector3 = (rot * Vector3.FORWARD + Vector3.UP * 0.85).normalized()

		# Lower quad (UV.y = 1.0 at root -> 0.48 at mid)
		_add_tri(st, b_l, b_r, m_r, Vector2(0.0, 1.0), Vector2(1.0, 1.0), Vector2(1.0, 0.48), root_col, root_col, mid_col, n_base)
		_add_tri(st, b_l, m_r, m_l, Vector2(0.0, 1.0), Vector2(1.0, 0.48), Vector2(0.0, 0.48), root_col, mid_col, mid_col, n_base)
		# Upper quad (UV.y = 0.48 at mid -> 0.0 at tip)
		_add_tri(st, m_l, m_r, t_r, Vector2(0.0, 0.48), Vector2(1.0, 0.48), Vector2(1.0, 0.0), mid_col, mid_col, tip_col, Vector3.UP)
		_add_tri(st, m_l, t_r, t_l, Vector2(0.0, 0.48), Vector2(1.0, 0.0), Vector2(0.0, 0.0), mid_col, tip_col, tip_col, Vector3.UP)

	st.generate_tangents()
	return st.commit()


static func create_pine_canopy_cluster_mesh(bough_size: float = 2.4) -> ArrayMesh:
	## Creates a lush organic spray of angled Scots pine bough cards with outward-bent normals
	## and center-darkened AO so crowns read full and volumetric from any angle.
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)

	var offsets: Array[Vector3] = [
		Vector3(0.0, 0.25, 0.0),
		Vector3(0.85, 0.05, 0.45),
		Vector3(-0.78, -0.05, 0.55),
		Vector3(0.45, 0.12, -0.82),
		Vector3(-0.62, 0.18, -0.60),
		Vector3(1.15, -0.18, -0.25),
		Vector3(-1.05, -0.14, 0.15),
		Vector3(0.15, 0.48, 0.22),
	]
	var scales: PackedFloat32Array = [1.05, 0.92, 0.88, 0.90, 0.84, 0.78, 0.80, 0.75]

	for idx: int in range(offsets.size()):
		var center: Vector3 = offsets[idx]
		var half: float = bough_size * 0.5 * scales[idx]
		var yaw: float = float(idx) * 0.92
		var pitch: float = deg_to_rad(-18.0 + float(idx % 3) * 14.0)
		var basis_a := Basis(Vector3.UP, yaw) * Basis(Vector3.RIGHT, pitch)
		var basis_b := basis_a * Basis(Vector3.UP, PI * 0.48) * Basis(Vector3.FORWARD, deg_to_rad(16.0))

		for b: Basis in [basis_a, basis_b]:
			var p0: Vector3 = center + b * Vector3(-half, -half * 0.35, 0.0)
			var p1: Vector3 = center + b * Vector3(half, -half * 0.35, 0.0)
			var p2: Vector3 = center + b * Vector3(half, half * 0.95, 0.0)
			var p3: Vector3 = center + b * Vector3(-half, half * 0.95, 0.0)

			var n_out: Vector3 = (center.normalized() * 0.45 + Vector3.UP * 0.85).normalized()
			var c_inner := Color(0.55, 0.55, 0.55, 1.0)
			var c_outer := Color(1.0, 1.0, 1.0, 1.0)

			_add_tri(st, p0, p1, p2, Vector2(0.0, 1.0), Vector2(1.0, 1.0), Vector2(1.0, 0.0), c_inner, c_inner, c_outer, n_out)
			_add_tri(st, p0, p2, p3, Vector2(0.0, 1.0), Vector2(1.0, 0.0), Vector2(0.0, 0.0), c_inner, c_outer, c_outer, n_out)

	st.generate_tangents()
	return st.commit()


static func create_gnarled_trunk_mesh(
	height: float,
	base_radius: float,
	top_radius: float,
	wind_lean_dir: Vector2,
	lean_amount: float,
	seed_val: int
) -> ArrayMesh:
	## Builds a curved, tapered, gnarled Caledonian pine trunk + 3 upper limbs (>= 2.8m clear).
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)

	var rng := RandomNumberGenerator.new()
	rng.seed = seed_val
	var wdir: Vector2 = wind_lean_dir.normalized()

	var rings: int = 12
	var radial: int = 10
	var spine: Array[Vector3] = []
	var radii: PackedFloat32Array = []

	for r: int in range(rings + 1):
		var t: float = float(r) / float(rings)
		var y: float = -0.35 + t * (height + 0.35)
		var lean: float = pow(t, 1.45) * lean_amount
		var gnarl_x: float = sin(t * TAU * 1.3 + float(seed_val)) * 0.16 * t
		var gnarl_z: float = cos(t * TAU * 1.1 + float(seed_val) * 0.7) * 0.14 * t
		spine.append(Vector3(wdir.x * lean + gnarl_x, y, wdir.y * lean + gnarl_z))
		var flare: float = 1.0 + pow(maxf(0.0, 1.0 - t * 4.0), 2.0) * 0.55
		radii.append(lerpf(base_radius, top_radius, pow(t, 0.85)) * flare)

	_append_tube(st, spine, radii, radial, 1.0)

	# Add 3 twisted upper bough limbs starting above 3.2 m (keeps >= 2.8 m camera clearance)
	for b_idx: int in range(3):
		var start_t: float = 0.56 + float(b_idx) * 0.14
		var start_ring: int = clampi(int(start_t * float(rings)), 5, rings - 1)
		var origin: Vector3 = spine[start_ring]
		var yaw: float = float(b_idx) * 2.15 + rng.randf_range(-0.35, 0.35)
		var dir_xz := Vector2(cos(yaw), sin(yaw)) * 0.65 + wdir * 0.55
		dir_xz = dir_xz.normalized()
		var limb_len: float = rng.randf_range(1.6, 2.5)
		var limb_spine: Array[Vector3] = []
		var limb_radii: PackedFloat32Array = []
		for k: int in range(5):
			var lt: float = float(k) / 4.0
			var lp: Vector3 = origin + Vector3(
				dir_xz.x * limb_len * lt,
				limb_len * (0.28 * lt + 0.12 * sin(lt * PI)),
				dir_xz.y * limb_len * lt
			)
			limb_spine.append(lp)
			limb_radii.append(lerpf(radii[start_ring] * 0.52, 0.045, lt))
		_append_tube(st, limb_spine, limb_radii, 6, 0.65)

	st.generate_normals()
	st.generate_tangents()
	return st.commit()


static func _append_tube(
	st: SurfaceTool,
	spine: Array[Vector3],
	radii: PackedFloat32Array,
	radial: int,
	v_scale: float
) -> void:
	var count: int = spine.size()
	if count < 2:
		return
	for r: int in range(count - 1):
		var p0: Vector3 = spine[r]
		var p1: Vector3 = spine[r + 1]
		var tangent: Vector3 = (p1 - p0).normalized()
		var ref_up: Vector3 = Vector3.FORWARD if absf(tangent.dot(Vector3.UP)) > 0.92 else Vector3.UP
		var side: Vector3 = tangent.cross(ref_up).normalized()
		var fwd: Vector3 = side.cross(tangent).normalized()

		var r0: float = radii[r]
		var r1: float = radii[r + 1]
		var v0: float = float(r) * 0.45 * v_scale
		var v1: float = float(r + 1) * 0.45 * v_scale

		for s: int in range(radial):
			var a0: float = (TAU / float(radial)) * float(s)
			var a1: float = (TAU / float(radial)) * float(s + 1)
			var d0: Vector3 = side * cos(a0) + fwd * sin(a0)
			var d1: Vector3 = side * cos(a1) + fwd * sin(a1)

			var v_bl: Vector3 = p0 + d0 * r0
			var v_br: Vector3 = p0 + d1 * r0
			var v_tr: Vector3 = p1 + d1 * r1
			var v_tl: Vector3 = p1 + d0 * r1

			var u0: float = float(s) / float(radial)
			var u1: float = float(s + 1) / float(radial)

			_add_tri(st, v_bl, v_br, v_tr, Vector2(u0, v0), Vector2(u1, v0), Vector2(u1, v1), Color.WHITE, Color.WHITE, Color.WHITE, d0)
			_add_tri(st, v_bl, v_tr, v_tl, Vector2(u0, v0), Vector2(u1, v1), Vector2(u0, v1), Color.WHITE, Color.WHITE, Color.WHITE, d0)


static func _add_tri(
	st: SurfaceTool,
	p0: Vector3,
	p1: Vector3,
	p2: Vector3,
	uv0: Vector2,
	uv1: Vector2,
	uv2: Vector2,
	c0: Color,
	c1: Color,
	c2: Color,
	normal: Vector3
) -> void:
	st.set_normal(normal)
	st.set_color(c0)
	st.set_uv(uv0)
	st.add_vertex(p0)

	st.set_normal(normal)
	st.set_color(c1)
	st.set_uv(uv1)
	st.add_vertex(p1)

	st.set_normal(normal)
	st.set_color(c2)
	st.set_uv(uv2)
	st.add_vertex(p2)
