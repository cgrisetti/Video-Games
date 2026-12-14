#!/usr/bin/env python3
"""Fetch CC0 PBR texture packs from Poly Haven or AmbientCG and pack them for Godot 4.7 / Terrain3D.

Examples:
  # Search catalogs
  python3 .agents/skills/world-artist/scripts/fetch_cc0_pbr.py --source polyhaven --search "moss rock"
  python3 .agents/skills/world-artist/scripts/fetch_cc0_pbr.py --source ambientcg --search "mud"

  # Fetch & pack Terrain3D RGBA pairs (albedo_height.png + normal_roughness.png, OpenGL +Y normals)
  python3 .agents/skills/world-artist/scripts/fetch_cc0_pbr.py \
    --source polyhaven --id rocky_terrain_02 --res 2k --terrain3d --out assets/textures/pbr/dry_basalt

  python3 .agents/skills/world-artist/scripts/fetch_cc0_pbr.py \
    --source ambientcg --id Ground054 --res 2K --terrain3d --pack-orm --out assets/textures/pbr/wet_peat
"""

from __future__ import annotations

import argparse
import io
import json
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

try:
    from PIL import Image, ImageOps
except ImportError:
    Image = None  # type: ignore[assignment]
    ImageOps = None  # type: ignore[assignment]

USER_AGENT = "RiddleInMist-WorldArtist/1.0 (+https://godotengine.org)"


def http_get_bytes(url: str, timeout: int = 45) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.read()
    except urllib.error.URLError as exc:
        # macOS system Python often lacks a bundled CA store; fall back to curl (uses macOS Keychain CAs)
        if "CERTIFICATE_VERIFY_FAILED" in str(exc):
            res = subprocess.run(
                ["curl", "-fsSL", "-A", USER_AGENT, "--max-time", str(timeout), url],
                capture_output=True,
                check=False,
            )
            if res.returncode == 0:
                return res.stdout
            raise urllib.error.URLError(
                f"curl fallback failed ({res.returncode}): {res.stderr.decode('utf-8', errors='replace').strip()}"
            ) from exc
        raise


def http_get_json(url: str, timeout: int = 30) -> Any:
    return json.loads(http_get_bytes(url, timeout=timeout).decode("utf-8"))


# ---------------------------------------------------------------------------
# Catalog Search
# ---------------------------------------------------------------------------

def search_polyhaven(query: str, limit: int = 15) -> int:
    data = http_get_json("https://api.polyhaven.com/assets?t=textures")
    terms = [t.strip().lower() for t in query.split() if t.strip()]
    matches: List[Tuple[int, str, str, List[str]]] = []
    for slug, info in data.items():
        name = str(info.get("name", slug))
        tags = [str(t).lower() for t in info.get("tags", [])]
        cats = [str(c).lower() for c in info.get("categories", [])]
        haystack = f"{slug.lower()} {name.lower()} {' '.join(tags)} {' '.join(cats)}"
        score = sum(1 for t in terms if t in haystack)
        if score == len(terms):
            matches.append((int(info.get("download_count", 0)), slug, name, cats[:3]))
    matches.sort(reverse=True)
    if not matches:
        print(f"No Poly Haven textures matched '{query}'.")
        return 0
    print(f"Poly Haven CC0 textures matching '{query}' (showing up to {limit}):")
    for dl, slug, name, cats in matches[:limit]:
        print(f"  {slug:<32} | {name:<32} | cats={','.join(cats)} | dls={dl}")
    return 0


def search_ambientcg(query: str, limit: int = 15) -> int:
    params = urllib.parse.urlencode({"type": "Material", "q": query, "limit": str(limit)})
    url = f"https://ambientcg.com/api/v2/full_json?{params}"
    data = http_get_json(url)
    assets = data.get("foundAssets", [])
    if not assets:
        print(f"No AmbientCG materials matched '{query}'.")
        return 0
    print(f"AmbientCG CC0 materials matching '{query}' ({len(assets)} shown):")
    for item in assets:
        aid = item.get("assetId", "")
        disp = item.get("displayName", aid)
        tags = ",".join(item.get("tags", [])[:5])
        print(f"  {aid:<24} | {disp:<30} | tags={tags}")
    return 0


# ---------------------------------------------------------------------------
# Downloaders
# ---------------------------------------------------------------------------

def _pick_format_url(res_node: Dict[str, Any]) -> Optional[Tuple[str, str]]:
    """Return (ext, url) preferring png over jpg."""
    for ext in ("png", "jpg", "jpeg"):
        entry = res_node.get(ext)
        if isinstance(entry, dict) and "url" in entry:
            return ext, str(entry["url"])
    if "url" in res_node:
        url = str(res_node["url"])
        ext = Path(urllib.parse.urlparse(url).path).suffix.lstrip(".") or "png"
        return ext, url
    return None


def _extract_polyhaven_map_url(payload: Dict[str, Any], candidates: List[str], res: str) -> Optional[Tuple[str, str]]:
    res_lower = res.lower()
    # Pattern A (live Poly Haven API): top-level map key -> res -> ext -> {url}
    for key in candidates:
        for actual_key, val in payload.items():
            if actual_key.lower() == key.lower() and isinstance(val, dict):
                if res_lower in val and isinstance(val[res_lower], dict):
                    picked = _pick_format_url(val[res_lower])
                    if picked:
                        return picked
    # Pattern B (nested under "texture" -> res -> key)
    tex_root = payload.get("texture")
    if isinstance(tex_root, dict) and res_lower in tex_root and isinstance(tex_root[res_lower], dict):
        res_block = tex_root[res_lower]
        for key in candidates:
            for actual_key, val in res_block.items():
                if actual_key.lower() == key.lower() and isinstance(val, dict):
                    picked = _pick_format_url(val)
                    if picked:
                        return picked
    return None


def fetch_polyhaven(asset_id: str, res: str, out_dir: Path) -> Dict[str, Path]:
    url = f"https://api.polyhaven.com/files/{urllib.parse.quote(asset_id)}"
    payload = http_get_json(url)
    if not isinstance(payload, dict) or not payload:
        raise RuntimeError(f"Poly Haven returned empty metadata for '{asset_id}'.")

    raw_dir = out_dir / "raw"
    raw_dir.mkdir(parents=True, exist_ok=True)

    wanted = {
        "albedo": ["Diffuse", "diff", "albedo", "col"],
        "normal_gl": ["nor_gl", "normal_gl"],
        "normal_dx": ["nor_dx", "normal_dx"],
        "roughness": ["Rough", "rough", "roughness"],
        "height": ["Displacement", "disp", "bump", "height"],
        "ao": ["AO", "ao"],
        "arm": ["arm"],
    }

    saved: Dict[str, Path] = {}
    for canonical, aliases in wanted.items():
        if canonical == "normal_dx" and "normal_gl" in saved:
            continue
        found = _extract_polyhaven_map_url(payload, aliases, res)
        if not found:
            continue
        ext, dl_url = found
        dest = raw_dir / f"{canonical}.{ext}"
        print(f"  [polyhaven] downloading {canonical} ({res}) -> {dest}")
        dest.write_bytes(http_get_bytes(dl_url))
        saved[canonical] = dest

    if "albedo" not in saved:
        raise RuntimeError(
            f"Could not find albedo/diffuse map for Poly Haven '{asset_id}' at resolution '{res}'."
        )
    return saved


def fetch_ambientcg(asset_id: str, res: str, out_dir: Path) -> Dict[str, Path]:
    params = urllib.parse.urlencode({"id": asset_id, "include": "downloadData"})
    url = f"https://ambientcg.com/api/v2/full_json?{params}"
    data = http_get_json(url)
    assets = data.get("foundAssets", [])
    if not assets:
        raise RuntimeError(f"AmbientCG asset '{asset_id}' not found.")

    dl_folders = assets[0].get("downloadFolders", {}).get("default", {})
    zips = (
        dl_folders.get("downloadFiletypeCategories", {})
        .get("zip", {})
        .get("downloads", [])
    )
    res_upper = res.upper()
    chosen = None
    # Prefer PNG zip, fallback to JPG zip
    for fmt in ("PNG", "JPG"):
        for z in zips:
            attr = str(z.get("attribute", "") or z.get("downloadId", "")).upper()
            if res_upper in attr and fmt in attr:
                chosen = z
                break
        if chosen:
            break
    if not chosen and zips:
        chosen = zips[0]
    if not chosen or not chosen.get("downloadLink"):
        raise RuntimeError(f"No downloadable zip found for AmbientCG '{asset_id}' ({res_upper}).")

    dl_url = str(chosen["downloadLink"])
    print(f"  [ambientcg] downloading {chosen.get('attribute', res_upper)} zip -> {dl_url}")
    zip_bytes = http_get_bytes(dl_url, timeout=90)

    raw_dir = out_dir / "raw"
    raw_dir.mkdir(parents=True, exist_ok=True)
    saved: Dict[str, Path] = {}

    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
        for member in zf.namelist():
            low = member.lower()
            if not (low.endswith(".png") or low.endswith(".jpg") or low.endswith(".jpeg")):
                continue
            ext = Path(member).suffix.lstrip(".").lower()
            canonical: Optional[str] = None
            if "_color." in low or "_albedo." in low:
                canonical = "albedo"
            elif "_normalgl." in low:
                canonical = "normal_gl"
            elif "_normaldx." in low:
                canonical = "normal_dx"
            elif "_roughness." in low:
                canonical = "roughness"
            elif "_displacement." in low or "_height." in low:
                canonical = "height"
            elif "_ambientocclusion." in low or "_ao." in low:
                canonical = "ao"
            if canonical:
                dest = raw_dir / f"{canonical}.{ext}"
                dest.write_bytes(zf.read(member))
                saved[canonical] = dest

    if "albedo" not in saved:
        raise RuntimeError(f"AmbientCG zip for '{asset_id}' did not contain a Color/Albedo map.")
    return saved


# ---------------------------------------------------------------------------
# Channel Packing (Godot OpenGL Normals, Terrain3D RGBA, ORM)
# ---------------------------------------------------------------------------

def ensure_opengl_normal(saved: Dict[str, Path], out_dir: Path) -> Optional[Path]:
    if "normal_gl" in saved:
        return saved["normal_gl"]
    if "normal_dx" in saved and Image is not None:
        img = Image.open(saved["normal_dx"]).convert("RGB")
        r, g, b = img.split()
        g_flipped = ImageOps.invert(g)
        gl_img = Image.merge("RGB", (r, g_flipped, b))
        gl_path = out_dir / "raw" / "normal_gl.png"
        gl_img.save(gl_path)
        saved["normal_gl"] = gl_path
        print(f"  [pack] converted NormalDX -> OpenGL Normal (+Y): {gl_path}")
        return gl_path
    return None


def _load_luma(path: Optional[Path], size: Tuple[int, int], default_val: int) -> "Image.Image":
    assert Image is not None
    if path and path.exists():
        im = Image.open(path).convert("L")
        if im.size != size:
            im = im.resize(size, Image.Resampling.BILINEAR)
        return im
    return Image.new("L", size, default_val)


def pack_textures(saved: Dict[str, Path], out_dir: Path, terrain3d: bool, pack_orm: bool) -> List[Path]:
    outputs: List[Path] = []
    if Image is None:
        print("WARN: Pillow (PIL) not installed; skipping channel packing.", file=sys.stderr)
        return outputs

    # Unpack ARM if Poly Haven shipped combined AO/Roughness/Metallic without standalone AO/Rough
    if "arm" in saved and ("ao" not in saved or "roughness" not in saved):
        arm = Image.open(saved["arm"]).convert("RGB")
        ao_ch, rough_ch, _metal_ch = arm.split()
        if "ao" not in saved:
            ao_p = out_dir / "raw" / "ao.png"
            ao_ch.save(ao_p)
            saved["ao"] = ao_p
        if "roughness" not in saved:
            r_p = out_dir / "raw" / "roughness.png"
            rough_ch.save(r_p)
            saved["roughness"] = r_p

    albedo_img = Image.open(saved["albedo"]).convert("RGB")
    size = albedo_img.size
    normal_path = ensure_opengl_normal(saved, out_dir)

    if terrain3d:
        height_l = _load_luma(saved.get("height"), size, 128)
        ah_path = out_dir / "albedo_height.png"
        Image.merge("RGBA", (*albedo_img.split(), height_l)).save(ah_path)
        outputs.append(ah_path)
        print(f"  [terrain3d] packed Albedo + Height -> {ah_path}")

        if normal_path and normal_path.exists():
            norm_img = Image.open(normal_path).convert("RGB")
            if norm_img.size != size:
                norm_img = norm_img.resize(size, Image.Resampling.BILINEAR)
        else:
            norm_img = Image.new("RGB", size, (128, 128, 255))
        rough_l = _load_luma(saved.get("roughness"), size, 215)
        nr_path = out_dir / "normal_roughness.png"
        Image.merge("RGBA", (*norm_img.split(), rough_l)).save(nr_path)
        outputs.append(nr_path)
        print(f"  [terrain3d] packed OpenGL Normal + Roughness -> {nr_path}")

    if pack_orm:
        ao_l = _load_luma(saved.get("ao"), size, 255)
        rough_l = _load_luma(saved.get("roughness"), size, 215)
        metal_l = Image.new("L", size, 0)
        orm_path = out_dir / "orm.png"
        Image.merge("RGB", (ao_l, rough_l, metal_l)).save(orm_path)
        outputs.append(orm_path)
        print(f"  [orm] packed AO/Roughness/Metallic -> {orm_path}")

    return outputs


def record_attribution(project_root: Path, source: str, asset_id: str, res: str, out_dir: Path) -> None:
    attr_path = project_root / "assets" / "textures" / "ATTRIBUTION.md"
    attr_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        rel_out = out_dir.resolve().relative_to(project_root.resolve()).as_posix()
    except ValueError:
        rel_out = out_dir.as_posix()

    header = (
        "# CC0 Texture & PBR Attribution Log\n\n"
        "All textures listed below are CC0 1.0 Public Domain assets fetched via "
        "`.agents/skills/world-artist/scripts/fetch_cc0_pbr.py`.\n\n"
        "| Source | Asset ID | License | Resolution | Local Directory |\n"
        "| :--- | :--- | :--- | :--- | :--- |\n"
    )
    row = f"| {source} | `{asset_id}` | CC0 1.0 | `{res}` | `{rel_out}` |\n"

    if not attr_path.exists():
        attr_path.write_text(header + row, encoding="utf-8")
        return

    existing = attr_path.read_text(encoding="utf-8")
    if f"| {source} | `{asset_id}` |" not in existing:
        attr_path.write_text(existing + row, encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="Fetch & pack CC0 PBR textures for Godot 4.7 / Terrain3D.")
    parser.add_argument("--source", choices=["polyhaven", "ambientcg"], required=True)
    parser.add_argument("--search", help="Search the selected CC0 catalog instead of downloading")
    parser.add_argument("--id", dest="asset_id", help="Exact asset slug/ID to download")
    parser.add_argument("--res", default="2k", help="Target resolution (e.g., 1k, 2k, 4k)")
    parser.add_argument("--out", help="Output directory (e.g., assets/textures/pbr/dry_basalt)")
    parser.add_argument("--terrain3d", action="store_true", help="Pack Terrain3D albedo_height.png & normal_roughness.png")
    parser.add_argument("--pack-orm", action="store_true", help="Pack standard Godot orm.png (R=AO, G=Rough, B=Metal)")
    parser.add_argument("--limit", type=int, default=15, help="Max search results")
    args = parser.parse_args()

    try:
        if args.search:
            if args.source == "polyhaven":
                return search_polyhaven(args.search, limit=args.limit)
            return search_ambientcg(args.search, limit=args.limit)

        if not args.asset_id or not args.out:
            parser.error("Provide --id and --out when downloading (or use --search).")

        out_dir = Path(args.out)
        out_dir.mkdir(parents=True, exist_ok=True)

        print(f"==> Fetching {args.source} CC0 asset '{args.asset_id}' ({args.res}) -> {out_dir}")
        if args.source == "polyhaven":
            saved = fetch_polyhaven(args.asset_id, args.res, out_dir)
        else:
            saved = fetch_ambientcg(args.asset_id, args.res, out_dir)

        pack_textures(saved, out_dir, terrain3d=args.terrain3d, pack_orm=args.pack_orm)

        project_root = Path.cwd()
        record_attribution(project_root, args.source, args.asset_id, args.res, out_dir)
        print(f"PASS: Downloaded & processed '{args.asset_id}' into {out_dir}")
        return 0
    except urllib.error.URLError as exc:
        print(f"FAIL: Network error contacting {args.source}: {exc}", file=sys.stderr)
        return 2
    except Exception as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
