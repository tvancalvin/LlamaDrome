#!/usr/bin/env python3
"""Preprocess black-on-white dancer clips into compact vector JSON.

The source clips are read only. Frames are sampled at the configured rate,
thresholded, cleaned, traced with potrace, and written as SVG path strings in
one fixed view box so every frame and clip uses the same position and scale.
"""

from __future__ import annotations

import argparse
import io
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

try:
    import numpy as np
    from PIL import Image, ImageDraw, ImageFont
except ImportError as exc:  # pragma: no cover - dependency error path
    print(
        "error: missing Python package: "
        f"{exc.name or exc}. Install with: sudo dnf install python3-pillow python3-numpy",
        file=sys.stderr,
    )
    raise SystemExit(1)

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG_PATH = REPO_ROOT / "dancer.config.json"
VIDEO_EXTENSIONS = {".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi"}

DEFAULT_CONFIG: dict[str, Any] = {
    "sourceDir": "~/clips",
    "outputDir": "src/generated/dancer",
    "reviewDir": "dancer-review",
    "fps": 25,
    "threshold": 128,
    "minComponentArea": 12,
    "potrace": {
        "turdsize": 4,
        "alphamax": 1.0,
        "opttolerance": 0.2,
    },
    "contactSheet": {
        "columns": 10,
        "rows": 10,
        "tileWidth": 200,
    },
    "clips": {},
}

SVG_PATH_RE = re.compile(r"<path\b[^>]*\bd=\"([^\"]+)\"", re.DOTALL)
SVG_VIEWBOX_RE = re.compile(r"\bviewBox=\"([^\"]+)\"")
SVG_TRANSFORM_RE = re.compile(
    r"translate\(\s*([-+0-9.eE]+)[,\s]+([-+0-9.eE]+)\s*\)"
    r"\s*scale\(\s*([-+0-9.eE]+)[,\s]+([-+0-9.eE]+)\s*\)"
)


def fail(message: str) -> None:
    print(f"error: {message}", file=sys.stderr)
    raise SystemExit(1)


def expand_path(value: str | os.PathLike[str]) -> Path:
    path = Path(os.path.expanduser(str(value)))
    if not path.is_absolute():
        path = REPO_ROOT / path
    return path.resolve()


def parse_number(value: Any) -> float | None:
    if isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(number):
        return None
    return number


def load_config(config_path: Path) -> tuple[dict[str, Any], Path, Path, Path]:
    if not config_path.is_file():
        fail(f"config file not found: {config_path}")
    try:
        raw = json.loads(config_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        fail(f"invalid JSON in {config_path}: {exc}")
    if not isinstance(raw, dict):
        fail(f"config root must be an object: {config_path}")

    config = json.loads(json.dumps(DEFAULT_CONFIG))
    for key in ("sourceDir", "outputDir", "reviewDir", "fps", "threshold", "minComponentArea"):
        if key in raw:
            config[key] = raw[key]
    for section in ("potrace", "contactSheet"):
        if section in raw:
            if not isinstance(raw[section], dict):
                fail(f"config '{section}' must be an object")
            config[section].update(raw[section])
    if "clips" in raw:
        if not isinstance(raw["clips"], dict):
            fail("config 'clips' must be an object")
        config["clips"] = raw["clips"]

    fps = parse_number(config["fps"])
    if fps is None or fps <= 0:
        fail("config 'fps' must be a positive number")
    config["fps"] = int(fps) if float(fps).is_integer() else fps

    threshold = config["threshold"]
    if isinstance(threshold, bool) or not isinstance(threshold, int) or not 1 <= threshold <= 254:
        fail("config 'threshold' must be an integer from 1 to 254")

    min_area = config["minComponentArea"]
    if isinstance(min_area, bool) or not isinstance(min_area, int) or min_area < 1:
        fail("config 'minComponentArea' must be a positive integer")

    potrace = config["potrace"]
    for key in ("turdsize", "alphamax", "opttolerance"):
        if parse_number(potrace.get(key)) is None:
            fail(f"config 'potrace.{key}' must be a number")
    if isinstance(potrace["turdsize"], bool) or float(potrace["turdsize"]) < 0 or not float(potrace["turdsize"]).is_integer():
        fail("config 'potrace.turdsize' must be a non-negative integer")
    potrace["turdsize"] = int(potrace["turdsize"])
    for key in ("alphamax", "opttolerance"):
        if float(potrace[key]) < 0:
            fail(f"config 'potrace.{key}' must be zero or more")

    sheet = config["contactSheet"]
    for key in ("columns", "rows", "tileWidth"):
        val = sheet.get(key)
        if isinstance(val, bool) or not isinstance(val, int) or val < 1:
            fail(f"config 'contactSheet.{key}' must be a positive integer")
    if sheet["tileWidth"] < 160:
        fail("config 'contactSheet.tileWidth' must be at least 160")

    source_dir = expand_path(config["sourceDir"])
    output_dir = expand_path(config["outputDir"])
    review_dir = expand_path(config["reviewDir"])
    return config, source_dir, output_dir, review_dir


def imagemagick_command() -> str | None:
    return shutil.which("magick") or shutil.which("convert")


def require_external_tools() -> None:
    missing = [tool for tool in ("ffmpeg", "ffprobe", "potrace") if shutil.which(tool) is None]
    if imagemagick_command() is None:
        missing.append("ImageMagick (magick or convert)")
    if missing:
        fail(
            "missing required tool(s): "
            + ", ".join(missing)
            + ". On Fedora run: sudo dnf install ffmpeg potrace ImageMagick python3-pillow python3-numpy"
        )


def discover_clips(source_dir: Path) -> list[Path]:
    if not source_dir.is_dir():
        fail(f"clip source folder not found: {source_dir}")
    paths = sorted(
        (entry for entry in source_dir.iterdir() if entry.is_file() and entry.suffix.lower() in VIDEO_EXTENSIONS),
        key=lambda p: p.name.lower(),
    )
    if not paths:
        fail(f"no video clips found in {source_dir}")
    seen: dict[str, Path] = {}
    for path in paths:
        if path.stem in seen:
            fail(
                f"two clips share the name '{path.stem}': {seen[path.stem].name} and {path.name}. "
                "Rename one clip so their config names do not clash."
            )
        seen[path.stem] = path
    return paths


def probe_video(path: Path) -> dict[str, Any]:
    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "stream=codec_type,codec_name,width,height,r_frame_rate,avg_frame_rate,nb_frames,duration:format=duration,size",
        "-of",
        "json",
        str(path),
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        fail(f"ffprobe failed for {path.name}: {result.stderr.strip() or 'unknown error'}")
    try:
        data = json.loads(result.stdout)
    except json.JSONDecodeError as exc:
        fail(f"ffprobe returned invalid data for {path.name}: {exc}")
    video = next((s for s in data.get("streams", []) if s.get("codec_type") == "video"), None)
    if video is None:
        fail(f"no video stream found in {path.name}")
    width = int(video["width"])
    height = int(video["height"])
    rate = str(video.get("avg_frame_rate") or video.get("r_frame_rate") or "0/1")
    try:
        numerator, denominator = rate.split("/", 1)
        fps = float(numerator) / float(denominator) if float(denominator) else 0.0
    except (ValueError, ZeroDivisionError):
        fps = 0.0
    duration = parse_number(video.get("duration"))
    if duration is None:
        duration = parse_number(data.get("format", {}).get("duration"))
    nb_frames = parse_number(video.get("nb_frames"))
    fmt = data.get("format", {})
    size = parse_number(fmt.get("size"))
    audio_streams = [s for s in data.get("streams", []) if s.get("codec_type") == "audio"]
    return {
        "width": width,
        "height": height,
        "fps": fps,
        "duration": duration or 0.0,
        "nbFrames": int(nb_frames) if nb_frames else None,
        "size": int(size) if size else path.stat().st_size,
        "audio": bool(audio_streams),
    }


def clip_overrides(config: dict[str, Any], stem: str) -> dict[str, Any]:
    entry = config.get("clips", {}).get(stem, {})
    if not isinstance(entry, dict):
        fail(f"config entry for clip '{stem}' must be an object")
    return entry


def read_excluded_frames(settings: dict[str, Any], stem: str, frame_count: int) -> list[int]:
    raw = settings.get("excludeFrames", [])
    if not isinstance(raw, list):
        fail(f"'{stem}.excludeFrames' must be a list of frame numbers")
    result: set[int] = set()
    for value in raw:
        if isinstance(value, bool) or not isinstance(value, int):
            fail(f"'{stem}.excludeFrames' must contain only whole frame numbers")
        if value < 0 or value >= frame_count:
            fail(
                f"'{stem}.excludeFrames' has frame {value}, but this clip has "
                f"{frame_count} frames at the configured fps (valid: 0-{frame_count - 1})"
            )
        result.add(value)
    return sorted(result)


def read_ping_pong(settings: dict[str, Any], stem: str) -> bool:
    value = settings.get("pingPong", False)
    if not isinstance(value, bool):
        fail(f"'{stem}.pingPong' must be true or false")
    return value


def read_base_bpm(settings: dict[str, Any], stem: str) -> float | int | None:
    value = settings.get("baseBpm")
    if value is None:
        return None
    number = parse_number(value)
    if number is None or number <= 0:
        fail(f"'{stem}.baseBpm' must be a positive number or null")
    return int(number) if float(number).is_integer() else number


def decode_gray_frames(path: Path, width: int, height: int, fps: int | float) -> list[np.ndarray]:
    fps_text = str(int(fps)) if float(fps).is_integer() else str(fps)
    cmd = [
        "ffmpeg",
        "-v",
        "error",
        "-nostdin",
        "-i",
        str(path),
        "-map",
        "0:v:0",
        "-an",
        "-sn",
        "-vf",
        f"fps={fps_text}",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "gray",
        "-",
    ]
    process = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    frame_bytes = width * height
    frames: list[np.ndarray] = []
    try:
        assert process.stdout is not None
        while True:
            chunk = process.stdout.read(frame_bytes)
            if len(chunk) < frame_bytes:
                break
            frames.append(np.frombuffer(chunk, dtype=np.uint8).reshape(height, width).copy())
        stderr = process.stderr.read().decode("utf-8", errors="replace") if process.stderr else ""
        returncode = process.wait()
    finally:
        if process.poll() is None:
            process.kill()
            process.wait()
    if returncode != 0:
        fail(f"ffmpeg could not decode {path.name}: {stderr.strip() or 'unknown error'}")
    if not frames:
        fail(f"ffmpeg returned no frames for {path.name}")
    return frames


def decode_rgb_frames(
    path: Path, fps: int | float, width: int, height: int, tile_width: int, tile_height: int
) -> list[Image.Image]:
    fps_text = str(int(fps)) if float(fps).is_integer() else str(fps)
    cmd = [
        "ffmpeg",
        "-v",
        "error",
        "-nostdin",
        "-i",
        str(path),
        "-map",
        "0:v:0",
        "-an",
        "-sn",
        "-vf",
        f"fps={fps_text},scale={tile_width}:{tile_height}:flags=lanczos",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-",
    ]
    result = subprocess.run(cmd, capture_output=True)
    if result.returncode != 0:
        fail(f"ffmpeg could not read review frames for {path.name}: {result.stderr.decode(errors='replace').strip()}")
    frame_bytes = tile_width * tile_height * 3
    frames: list[Image.Image] = []
    for offset in range(0, len(result.stdout) - frame_bytes + 1, frame_bytes):
        chunk = result.stdout[offset : offset + frame_bytes]
        frames.append(Image.fromarray(np.frombuffer(chunk, dtype=np.uint8).reshape(tile_height, tile_width, 3)))
    return frames


def remove_small_components(mask: np.ndarray, min_area: int) -> tuple[np.ndarray, int, int]:
    """Keep foreground components of at least min_area pixels (4-connected)."""
    height, width = mask.shape
    flat = mask.reshape(-1)
    total = flat.size
    seen = np.zeros(total, dtype=bool)
    keep = np.zeros(total, dtype=bool)
    removed_count = 0
    removed_max = 0

    for start in np.flatnonzero(flat):
        start_index = int(start)
        if seen[start_index]:
            continue
        seen[start_index] = True
        stack = [start_index]
        component: list[int] = []
        while stack:
            index = stack.pop()
            component.append(index)
            x = index % width
            if index >= width:
                neighbor = index - width
                if flat[neighbor] and not seen[neighbor]:
                    seen[neighbor] = True
                    stack.append(neighbor)
            if index < total - width:
                neighbor = index + width
                if flat[neighbor] and not seen[neighbor]:
                    seen[neighbor] = True
                    stack.append(neighbor)
            if x > 0:
                neighbor = index - 1
                if flat[neighbor] and not seen[neighbor]:
                    seen[neighbor] = True
                    stack.append(neighbor)
            if x < width - 1:
                neighbor = index + 1
                if flat[neighbor] and not seen[neighbor]:
                    seen[neighbor] = True
                    stack.append(neighbor)
        if len(component) >= min_area:
            keep[component] = True
        else:
            removed_count += 1
            removed_max = max(removed_max, len(component))

    return keep.reshape(height, width), removed_count, removed_max


def write_pbm(path: Path, mask: np.ndarray) -> None:
    height, width = mask.shape
    with path.open("wb") as handle:
        handle.write(f"P4\n{width} {height}\n".encode("ascii"))
        handle.write(np.packbits(mask, axis=1).tobytes())


def trace_mask(
    mask: np.ndarray,
    work_dir: Path,
    frame_index: int,
    width: int,
    height: int,
    potrace: dict[str, Any],
) -> tuple[str, list[int | float] | None]:
    pbm_path = work_dir / f"frame-{frame_index:04d}.pbm"
    svg_path = work_dir / f"frame-{frame_index:04d}.svg"
    write_pbm(pbm_path, mask)
    cmd = [
        "potrace",
        "--svg",
        "--flat",
        "--unit",
        "1",
        "--turdsize",
        str(int(potrace["turdsize"])),
        "--alphamax",
        f"{float(potrace['alphamax']):g}",
        "--opttolerance",
        f"{float(potrace['opttolerance']):g}",
        "--output",
        str(svg_path),
        str(pbm_path),
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        fail(f"potrace failed for frame {frame_index}: {result.stderr.strip() or 'unknown error'}")

    svg_text = svg_path.read_text(encoding="utf-8")
    path_match = SVG_PATH_RE.search(svg_text)
    if not path_match:
        return "", None  # empty frame

    view_box_match = SVG_VIEWBOX_RE.search(svg_text)
    if not view_box_match:
        fail(f"potrace SVG has no viewBox for frame {frame_index}")
    view_box = [float(value) for value in view_box_match.group(1).split()]
    if view_box != [0.0, 0.0, float(width), float(height)]:
        fail(f"potrace viewBox changed for frame {frame_index}: {view_box}")

    transform_match = SVG_TRANSFORM_RE.search(svg_text)
    if not transform_match:
        fail(f"potrace SVG has an unexpected transform for frame {frame_index}")
    tx, ty, sx, sy = (float(value) for value in transform_match.groups())
    matrix = [sx, 0.0, 0.0, sy, tx, ty]
    expected = [1.0, 0.0, 0.0, -1.0, 0.0, float(height)]
    if matrix != expected:
        fail(
            "potrace returned an unexpected coordinate transform "
            f"for frame {frame_index}: {transform_match.group(0)}"
        )

    compact_path = " ".join(path_match.group(1).split())
    normalized_matrix = [int(v) if float(v).is_integer() else v for v in matrix]
    # Compact unused frame files immediately; the work folder is temporary anyway.
    pbm_path.unlink(missing_ok=True)
    svg_path.unlink(missing_ok=True)
    return compact_path, normalized_matrix


def resolve_held_frames(frame_count: int, excluded: list[int]) -> dict[int, int]:
    excluded_set = set(excluded)
    if len(excluded_set) >= frame_count:
        fail("cannot exclude every frame of a clip")
    held: dict[int, int] = {}
    previous_good: int | None = None
    for index in range(frame_count):
        if index in excluded_set:
            if previous_good is not None:
                held[index] = previous_good
        else:
            previous_good = index
    next_good: int | None = None
    for index in range(frame_count - 1, -1, -1):
        if index not in excluded_set:
            next_good = index
        elif index not in held:
            if next_good is None:
                fail("no usable frames remain after exclusions")
            held[index] = next_good
    return held


def pick_sheet_indices(frame_count: int, wanted: int, excluded: list[int]) -> list[int]:
    excluded_set = set(excluded)
    if len(excluded_set) > wanted:
        fail(
            f"{len(excluded_set)} excluded frames do not fit in a {wanted}-cell contact sheet. "
            "Increase contactSheet columns or rows."
        )
    if frame_count <= wanted:
        return list(range(frame_count))
    if wanted == 1:
        return sorted(excluded_set) if excluded_set else [0]
    selected = set(excluded_set)
    for cell in range(wanted):
        if len(selected) >= wanted:
            break
        selected.add(int(round(cell * (frame_count - 1) / (wanted - 1))))
    return sorted(selected)


def load_font(size: int, bold: bool = False) -> ImageFont.ImageFont:
    candidates: list[str] = []
    fc_match = shutil.which("fc-match")
    if fc_match:
        try:
            match = subprocess.check_output(
                [fc_match, "-f", "%{file}", "sans:bold" if bold else "sans"],
                text=True,
                stderr=subprocess.DEVNULL,
            ).strip()
            if match:
                candidates.append(match)
        except (OSError, subprocess.SubprocessError):
            pass
    if bold:
        candidates.extend(
            [
                "/usr/share/fonts/google-noto/NotoSans-Bold.ttf",
                "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            ]
        )
    else:
        candidates.extend(
            [
                "/usr/share/fonts/google-noto/NotoSans-Regular.ttf",
                "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            ]
        )
    for candidate in candidates:
        try:
            return ImageFont.truetype(candidate, size)
        except OSError:
            continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def fit_tile_width(tile_width: int, width: int, height: int) -> tuple[int, int]:
    tile_width -= tile_width % 2
    tile_height = int(round(tile_width * height / width / 2)) * 2
    return tile_width, max(2, tile_height)


def draw_sheet(
    *,
    out_path: Path,
    cols: int,
    rows: int,
    tile_width: int,
    tile_height: int,
    header_title: str,
    header_subtitle: str,
    items: list[dict[str, Any]],
    fps: float,
    frame_count: int,
) -> None:
    """Draw a labeled review sheet. Each item has index, image, excluded, held_from."""
    compact = tile_width <= 220
    gap = 3 if compact else 4
    pad = 14 if compact else 16
    label_height = 19 if compact else 24
    header_height = 56 if compact else 62
    width_out = pad * 2 + cols * tile_width + (cols - 1) * gap
    height_out = header_height + rows * (tile_height + label_height) + (rows - 1) * gap + pad

    canvas = Image.new("RGB", (width_out, height_out), (18, 21, 27))
    draw = ImageDraw.Draw(canvas)
    title_font = load_font(19 if compact else 20, bold=True)
    subtitle_font = load_font(12 if compact else 13)
    label_font = load_font(11 if compact else 13)
    tag_font = load_font(10 if compact else 12, bold=True)

    draw.text((pad, 9 if compact else 10), header_title, fill=(245, 246, 250), font=title_font)
    draw.text((pad, 34 if compact else 37), header_subtitle, fill=(165, 172, 186), font=subtitle_font)

    for cell, item in enumerate(items):
        row, col = divmod(cell, cols)
        if row >= rows:
            break
        x = pad + col * (tile_width + gap)
        y = header_height + row * (tile_height + label_height + gap)
        index = int(item["index"])
        excluded = bool(item.get("excluded"))
        held_from = item.get("held_from")
        frame = item["image"]

        if frame.mode != "RGB":
            frame = frame.convert("RGB")
        if frame.size != (tile_width, tile_height):
            frame = frame.resize((tile_width, tile_height), Image.Resampling.LANCZOS)
        canvas.paste(frame, (x, y))

        border = (236, 91, 99) if excluded else (63, 69, 83)
        draw.rectangle(
            [x - 1, y - 1, x + tile_width, y + tile_height],
            outline=border,
            width=2,
        )

        bar_fill = (66, 27, 31) if excluded else (30, 34, 43)
        draw.rectangle([x, y + tile_height, x + tile_width - 1, y + tile_height + label_height - 1], fill=bar_fill)

        time_text = f"{index / fps:.2f}s"
        label = f"f{index:03d}  {time_text}"
        label_color = (255, 190, 195) if excluded else (230, 232, 238)
        label_y = y + tile_height + (3 if compact else 4)
        draw.text((x + 5, label_y), label, fill=label_color, font=label_font)

        tag = ""
        tag_color = (255, 207, 102)
        if excluded:
            if not compact and held_from is not None:
                tag = f"EXCLUDED > f{int(held_from):03d}"
            else:
                tag = "EXCLUDED"
            tag_color = (255, 166, 172)
        elif index == 0:
            tag = "FIRST"
        elif index == frame_count - 1:
            tag = "LAST"
        if tag:
            tag_width = draw.textlength(tag, font=tag_font)
            draw.text(
                (x + tile_width - 5 - tag_width, label_y + (0 if compact else 1)),
                tag,
                fill=tag_color,
                font=tag_font,
            )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path, format="JPEG", quality=91, optimize=True)


def render_traced_frame(
    path_d: str,
    matrix: list[int | float],
    width: int,
    height: int,
    tile_width: int,
    tile_height: int,
) -> Image.Image:
    if not path_d:
        return Image.new("RGB", (tile_width, tile_height), (255, 255, 255))
    tool = imagemagick_command()
    if tool is None:
        fail("ImageMagick is required to render the traced preview. On Fedora run: sudo dnf install ImageMagick")
    a, b, c, d, e, f = matrix
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
        f'viewBox="0 0 {width} {height}">'
        f'<rect width="{width}" height="{height}" fill="white"/>'
        f'<g transform="matrix({a},{b},{c},{d},{e},{f})">'
        f'<path fill="black" fill-rule="nonzero" d="{path_d}"/></g></svg>'
    )
    result = subprocess.run(
        [tool, "svg:-", "-resize", f"{tile_width}x{tile_height}!", "png:-"],
        input=svg.encode("utf-8"),
        capture_output=True,
    )
    if result.returncode != 0:
        fail(
            "ImageMagick could not render the traced preview: "
            + (result.stderr.decode("utf-8", errors="replace").strip() or "unknown error")
        )
    try:
        with Image.open(io.BytesIO(result.stdout)) as image:
            return image.convert("RGB")
    except OSError as exc:
        fail(f"ImageMagick returned an unreadable preview image: {exc}")


def process_clip(
    path: Path,
    config: dict[str, Any],
    output_dir: Path,
    review_dir: Path,
) -> dict[str, Any]:
    stem = path.stem
    settings = clip_overrides(config, stem)
    meta = probe_video(path)
    width, height = meta["width"], meta["height"]
    target_fps = config["fps"]
    fps_text = str(int(target_fps)) if float(target_fps).is_integer() else str(target_fps)

    gray_frames = decode_gray_frames(path, width, height, target_fps)
    frame_count = len(gray_frames)
    excluded = read_excluded_frames(settings, stem, frame_count)
    ping_pong = read_ping_pong(settings, stem)
    base_bpm = read_base_bpm(settings, stem)
    held = resolve_held_frames(frame_count, excluded)

    threshold = int(config["threshold"])
    min_area = int(config["minComponentArea"])
    potrace = config["potrace"]

    source_masks: list[np.ndarray] = []
    removed_components = 0
    removed_max = 0
    for frame in gray_frames:
        raw_mask = frame < threshold
        cleaned, removed_count, removed_max_frame = remove_small_components(raw_mask, min_area)
        if not cleaned.any():
            fail(f"frame {len(source_masks)} of {path.name} is empty after threshold and speck removal")
        source_masks.append(cleaned)
        removed_components += removed_count
        removed_max = max(removed_max, removed_max_frame)
    del gray_frames

    paths: list[str] = []
    matrix: list[int | float] | None = None
    traced_cache: dict[int, tuple[str, list[int | float] | None]] = {}
    with tempfile.TemporaryDirectory(prefix="llamadrome-dancer-") as tmp:
        work_dir = Path(tmp)
        for index in range(frame_count):
            source_index = held.get(index, index)
            if source_index not in traced_cache:
                traced_cache[source_index] = trace_mask(
                    source_masks[source_index], work_dir, source_index, width, height, potrace
                )
            compact_path, frame_matrix = traced_cache[source_index]
            if compact_path:
                if frame_matrix is None:
                    fail(f"potrace returned an empty transform for frame {index}")
                if matrix is None:
                    matrix = frame_matrix
                elif matrix != frame_matrix:
                    fail(f"potrace transform changed between frames at frame {index}")
            paths.append(compact_path)
    if matrix is None:
        fail(f"all traced frames are empty for {path.name}")
    if not paths:
        fail(f"no traced frames for {path.name}")

    display_matrix = [int(v) if float(v).is_integer() else v for v in matrix]
    payload = {
        "name": stem,
        "source": path.name,
        "sourceSize": [width, height],
        "sourceFps": round(meta["fps"], 3) if meta["fps"] else None,
        "fps": target_fps,
        "frameCount": frame_count,
        "durationSeconds": round(frame_count / float(target_fps), 4),
        "viewBox": [0, 0, width, height],
        "pathTransform": display_matrix,
        "pingPong": ping_pong,
        "baseBpm": base_bpm,
        "excludedFrames": excluded,
        "frames": paths,
    }
    output_dir.mkdir(parents=True, exist_ok=True)
    json_path = output_dir / f"{stem}.json"
    temp_json_path = output_dir / f".{stem}.json.tmp"
    temp_json_path.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    os.replace(temp_json_path, json_path)

    sheet_cfg = config["contactSheet"]
    cols = int(sheet_cfg["columns"])
    rows = int(sheet_cfg["rows"])
    tile_width, tile_height = fit_tile_width(int(sheet_cfg["tileWidth"]), width, height)
    rgb_frames = decode_rgb_frames(path, target_fps, width, height, tile_width, tile_height)
    if len(rgb_frames) != frame_count:
        fail(
            f"frame count mismatch for {path.name}: gray pass returned {frame_count}, "
            f"RGB pass returned {len(rgb_frames)}"
        )

    sheet_indices = pick_sheet_indices(frame_count, cols * rows, excluded)
    excluded_set = set(excluded)
    excluded_text = ", ".join(f"{value:03d}" for value in excluded) if excluded else "none"
    loop_text = f"loop seam: f{frame_count - 1:03d} > f000" if frame_count > 1 else "single frame"
    subtitle = (
        f"{width}x{height} | {fps_text} fps | {frame_count} frames | "
        f"{frame_count / float(target_fps):.2f}s | {loop_text} | ping-pong: {'on' if ping_pong else 'off'} | "
        f"excluded: {excluded_text}"
    )

    contact_items: list[dict[str, Any]] = []
    preview_items: list[dict[str, Any]] = []
    preview_cache: dict[str, Image.Image] = {}
    for index in sheet_indices:
        held_source = held.get(index, index)
        contact_items.append(
            {
                "index": index,
                "image": rgb_frames[index],
                "excluded": index in excluded_set,
                "held_from": held_source,
            }
        )
        frame_path = paths[index]
        if frame_path not in preview_cache:
            preview_cache[frame_path] = render_traced_frame(
                frame_path, display_matrix, width, height, tile_width, tile_height
            )
        preview_items.append(
            {
                "index": index,
                "image": preview_cache[frame_path],
                "excluded": index in excluded_set,
                "held_from": held_source,
            }
        )

    contact_path = review_dir / f"{stem}_contact.jpg"
    draw_sheet(
        out_path=contact_path,
        cols=cols,
        rows=rows,
        tile_width=tile_width,
        tile_height=tile_height,
        header_title=stem,
        header_subtitle=subtitle,
        items=contact_items,
        fps=float(target_fps),
        frame_count=frame_count,
    )
    preview_path = review_dir / f"{stem}_silhouette-preview.jpg"
    draw_sheet(
        out_path=preview_path,
        cols=cols,
        rows=rows,
        tile_width=tile_width,
        tile_height=tile_height,
        header_title=f"{stem} - traced silhouette preview",
        header_subtitle=(
            f"from JSON paths | threshold {threshold} | min component {min_area} px | "
            f"specks removed: {removed_components} | ping-pong: {'on' if ping_pong else 'off'} | "
            f"excluded: {excluded_text}"
        ),
        items=preview_items,
        fps=float(target_fps),
        frame_count=frame_count,
    )

    return {
        "name": stem,
        "frames": frame_count,
        "fps": target_fps,
        "excluded": excluded,
        "pingPong": ping_pong,
        "removedComponents": removed_components,
        "removedMaxArea": removed_max,
        "jsonPath": json_path,
        "contactPath": contact_path,
        "previewPath": preview_path,
        "jsonBytes": json_path.stat().st_size,
    }


def print_list(paths: list[Path], config: dict[str, Any], source_dir: Path) -> None:
    print(f"Source folder: {source_dir}")
    columns = (
        ("Clip", 42),
        ("Resolution", 11),
        ("FPS", 6),
        ("Length", 9),
        ("Frames", 7),
        ("Audio", 11),
        ("Size", 9),
        ("Config", 11),
    )
    header = "".join(name.ljust(width) for name, width in columns)
    print(header.rstrip())
    print(" ".ljust(sum(width for _, width in columns), "-"))
    known = {path.stem for path in paths}
    for path in paths:
        meta = probe_video(path)
        length = f"{meta['duration']:.2f}s"
        frames = str(meta["nbFrames"]) if meta["nbFrames"] is not None else "?"
        audio = "yes" if meta["audio"] else "no"
        size = f"{meta['size'] / 1024 / 1024:.2f} MB"
        configured = "yes" if path.stem in config.get("clips", {}) else "default"
        values = (
            path.name[:41],
            f"{meta['width']}x{meta['height']}",
            f"{meta['fps']:.2f}".rstrip("0").rstrip(".") if meta["fps"] else "?",
            length,
            frames,
            audio,
            size,
            configured,
        )
        print("".join(str(v).ljust(width) for v, (_, width) in zip(values, columns)).rstrip())
    extra = sorted(set(config.get("clips", {})) - known)
    if extra:
        print(f"\nConfig entries with no matching clip: {', '.join(extra)}")
    print("\nUse: bun run clips:preprocess -- --clip <clip name without extension>")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", default=str(DEFAULT_CONFIG_PATH), help="Path to dancer.config.json")
    parser.add_argument("--list", action="store_true", help="List clips and video metadata, then exit")
    parser.add_argument(
        "--clip",
        action="append",
        metavar="NAME",
        help="Process only this clip (name without extension). Repeat to select more than one.",
    )
    args = parser.parse_args()

    config_path = Path(args.config).expanduser()
    if not config_path.is_absolute():
        config_path = (REPO_ROOT / config_path).resolve()
    config, source_dir, output_dir, review_dir = load_config(config_path)
    paths = discover_clips(source_dir)
    require_external_tools()

    if args.list:
        print_list(paths, config, source_dir)
        return

    by_stem = {path.stem: path for path in paths}
    if args.clip:
        selected_stems: list[str] = []
        for raw_name in args.clip:
            stem = Path(raw_name).stem if Path(raw_name).suffix.lower() in VIDEO_EXTENSIONS else raw_name
            if stem not in by_stem:
                fail(f"clip not found in {source_dir}: {raw_name}. Available: {', '.join(by_stem)}")
            if stem not in selected_stems:
                selected_stems.append(stem)
        selected = [by_stem[stem] for stem in selected_stems]
    else:
        selected = paths

    for path in selected:
        print(f"Processing {path.name}")
        result = process_clip(path, config, output_dir, review_dir)
        print(
            f"  frames: {result['frames']} at {result['fps']} fps | "
            f"ping-pong: {'on' if result['pingPong'] else 'off'} | "
            f"excluded: {len(result['excluded'])} | "
            f"specks removed: {result['removedComponents']} (largest {result['removedMaxArea']} px)"
        )
        print(f"  clip JSON:      {result['jsonPath']} ({result['jsonBytes']} bytes)")
        print(f"  contact sheet:  {result['contactPath']}")
        print(f"  traced preview: {result['previewPath']}")
    if len(selected) > 1:
        print(f"Processed {len(selected)} clips.")


if __name__ == "__main__":
    main()
