"""Generate reference-faithful rigged 3D twin models (GLB) via the Higgsfield CLI.

Uses the ``multi_image_to_3d`` model with the official front / side / back / 3-4
model-sheet crops so the resulting mesh keeps the Meta-Fitness character's face,
tattoo-free athletic build, black tank top and cargo trousers. Requires the
Higgsfield CLI (``npm i -g @higgsfield/cli``) with an authenticated account,
a Basic+ plan and credits (20 credits per model, see ``higgsfield generate cost``).

Usage::

    python scripts/generate_twin_glb.py --sex male --name twin-male
    python scripts/generate_twin_glb.py --sex female --name twin-female --pbr
    python scripts/generate_twin_glb.py --sex male --rig --wait-timeout 25m

Outputs go to ``web/assets/models/<name>.glb`` (and a sidecar ``<name>.json``
with the upstream job manifest for provenance).
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUT = ROOT / "web" / "assets" / "models"

sys.path.insert(0, str(Path(__file__).resolve().parent))
from generate_evolution_assets import (  # noqa: E402
    HIGGSFIELD_REFS,
    ensure_higgsfield_crops,
)

# Front/side/back/3-4 views give the multi-view reconstruction the most coverage;
# the face crop locks the facial identity.
VIEW_REFS = {
    "male": ["male-front-full", "male-side-full", "male-back-full", "male-34-full", "male-face"],
    "female": ["female-front-full", "female-side-full", "female-back-full", "female-34-full", "female-face"],
}

PROMPT = (
    "Full-body adult athletic character, {sex}, black sleeveless tank top, black cargo joggers, "
    "white athletic sneakers, neutral standing A-pose, realistic proportions, clean topology, "
    "game-ready real-time character."
)


def _find_asset_url(node) -> list[str]:
    urls: list[str] = []
    if isinstance(node, dict):
        for key, value in node.items():
            if isinstance(value, str) and value.startswith(("http://", "https://")):
                lower = value.lower().split("?")[0]
                if lower.endswith((".glb", ".gltf", ".zip", ".fbx", ".obj", ".usdz", ".png", ".jpg")):
                    urls.append(value)
            elif isinstance(value, (dict, list)):
                urls.extend(_find_asset_url(value))
    elif isinstance(node, list):
        for item in node:
            urls.extend(_find_asset_url(item))
    return urls


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--sex", choices=["male", "female"], default="male")
    parser.add_argument("--name", help="Output file stem (default twin-<sex>)")
    parser.add_argument("--model", default="multi_image_to_3d")
    parser.add_argument("--out", default=str(DEFAULT_OUT))
    parser.add_argument("--pbr", action="store_true", help="Generate PBR textures (implies --texture)")
    parser.add_argument("--texture", action="store_true", help="Texture the mesh")
    parser.add_argument("--rig", action="store_true", help="Enable auto-rigging for animation")
    parser.add_argument("--animation-action-id", type=int, default=None, help="Requires --rig")
    parser.add_argument("--pose", choices=["a-pose", "t-pose"], default="a-pose")
    parser.add_argument("--polycount", type=int, default=40000)
    parser.add_argument("--wait-timeout", default="25m")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)

    if args.animation_action_id is not None and not args.rig:
        parser.error("--animation-action-id requires --rig")
    if args.rig and not args.texture and not args.pbr:
        # rigging works without textures, keep the flags untouched
        pass
    name = args.name or f"twin-{args.sex}"
    out_dir = Path(args.out)
    if not out_dir.is_absolute():
        out_dir = ROOT / out_dir
    out_dir.mkdir(parents=True, exist_ok=True)

    exe = shutil.which("higgsfield") or shutil.which("higgsfield.cmd") or shutil.which("higgsfield.exe")
    if not exe and not args.dry_run:
        print("ERROR: higgsfield CLI not found. Install: npm install -g @higgsfield/cli", file=sys.stderr)
        return 2

    crops = ensure_higgsfield_crops()
    cmd = [
        exe or "higgsfield", "generate", "create", args.model,
        "--prompt", PROMPT.format(sex="man" if args.sex == "male" else "woman"),
    ]
    for ref in VIEW_REFS[args.sex]:
        cmd += ["--image", str(crops[ref])]
    cmd += [
        "--should_texture", "true" if (args.texture or args.pbr) else "false",
        "--enable_rigging", "true" if args.rig else "false",
        "--pose_mode", args.pose,
        "--target_polycount", str(args.polycount),
        "--wait", "--wait-timeout", args.wait_timeout, "--json",
    ]
    if args.pbr:
        cmd += ["--enable_pbr", "true"]
    if args.animation_action_id is not None:
        cmd += ["--enable_animation", "true", "--animation_action_id", str(args.animation_action_id)]

    if args.dry_run:
        print(" ".join(f'"{c}"' if " " in c else c for c in cmd))
        return 0

    print(f"Submitting multi-view 3D job for {name} ({args.sex}) ...", flush=True)
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    combined = f"{proc.stdout or ''}\n{proc.stderr or ''}"
    if proc.returncode != 0:
        print(combined.strip()[-500:], file=sys.stderr)
        return proc.returncode

    urls: list[str] = []
    manifest = None
    try:
        manifest = json.loads(proc.stdout)
        urls = _find_asset_url(manifest)
    except Exception:
        pass
    if not urls:
        urls = re.findall(r"https?://[^\s\"'<>]+", proc.stdout or "")
    if not urls:
        print("No asset URL found in CLI output:", (proc.stdout or "")[-400:], file=sys.stderr)
        return 1

    primary = next((u for u in urls if ".glb" in u.lower()), urls[0])
    suffix = ".glb" if ".glb" in primary.lower() else ".zip" if ".zip" in primary.lower() else primary.split("?")[0].rsplit(".", 1)[-1][:5]
    target = out_dir / f"{name}{suffix}"
    req = urllib.request.Request(primary, headers={"User-Agent": "Meta-fit-asset-pipeline/1.0"})
    with urllib.request.urlopen(req, timeout=300) as resp:
        target.write_bytes(resp.read())
    (out_dir / f"{name}.json").write_text(
        json.dumps({"source": "higgsfield", "model": args.model, "sex": args.sex, "urls": urls,
                    "manifest": manifest}, indent=2),
        encoding="utf-8",
    )
    print(f"Saved {target.relative_to(ROOT) if target.is_relative_to(ROOT) else target} ({target.stat().st_size // 1024} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
