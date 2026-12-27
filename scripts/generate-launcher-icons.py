from __future__ import annotations

import math
import sys
from pathlib import Path

from PIL import Image


COBALT = (44, 56, 232)
WARM_WHITE = (247, 248, 252)

LEGACY_SIZES = {
    "mdpi": 48,
    "hdpi": 72,
    "xhdpi": 96,
    "xxhdpi": 144,
    "xxxhdpi": 192,
}

FOREGROUND_SIZES = {
    "mdpi": 108,
    "hdpi": 162,
    "xhdpi": 216,
    "xxhdpi": 324,
    "xxxhdpi": 432,
}


def clamp(value: float, minimum: float = 0.0, maximum: float = 1.0) -> float:
    return max(minimum, min(maximum, value))


def normalize_source(source: Image.Image) -> tuple[Image.Image, Image.Image]:
    rgb = source.convert("RGB")
    legacy = Image.new("RGBA", rgb.size)
    foreground = Image.new("RGBA", rgb.size)

    legacy_pixels = []
    foreground_pixels = []

    for index, (red, green, blue) in enumerate(rgb.get_flattened_data()):
        x = index % rgb.width
        y = index // rgb.width
        inside_foreground_safe_area = (
            0.14 * rgb.width <= x <= 0.86 * rgb.width
            and 0.12 * rgb.height <= y <= 0.88 * rgb.height
        )
        neutral_spread = max(red, green, blue) - min(red, green, blue)
        if max(red, green, blue) < 80 or neutral_spread < 18:
            edge_alpha = int(round(clamp((red + green + blue) / (3 * 247)) * 255))
            legacy_pixels.append((*WARM_WHITE, edge_alpha))
            foreground_pixels.append((*COBALT, 0))
            continue

        blue_strength = clamp((blue - (red + green) / 2) / 170)
        blue_strength = clamp((blue_strength - 0.08) / 0.92)
        out_red = int(round(WARM_WHITE[0] * (1 - blue_strength) + COBALT[0] * blue_strength))
        out_green = int(round(WARM_WHITE[1] * (1 - blue_strength) + COBALT[1] * blue_strength))
        out_blue = int(round(WARM_WHITE[2] * (1 - blue_strength) + COBALT[2] * blue_strength))
        legacy_pixels.append((out_red, out_green, out_blue, 255))
        foreground_alpha = int(round(blue_strength * 255)) if inside_foreground_safe_area else 0
        foreground_pixels.append((*COBALT, foreground_alpha))

    legacy.putdata(legacy_pixels)
    foreground.putdata(foreground_pixels)
    return legacy, foreground


def circular_mask(size: int) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    pixels = mask.load()
    center = (size - 1) / 2
    radius = size / 2
    feather = max(1.0, size / 192)

    for y in range(size):
        for x in range(size):
            distance = math.hypot(x - center, y - center)
            alpha = int(round(clamp((radius - distance) / feather) * 255))
            pixels[x, y] = alpha
    return mask


def save_icons(source_path: Path, project_root: Path) -> None:
    with Image.open(source_path) as source:
        legacy_master, foreground_master = normalize_source(source)

    res_root = project_root / "android" / "app" / "src" / "main" / "res"

    for density, size in LEGACY_SIZES.items():
        output_dir = res_root / f"mipmap-{density}"
        output_dir.mkdir(parents=True, exist_ok=True)

        legacy = legacy_master.resize((size, size), Image.Resampling.LANCZOS)
        legacy.save(output_dir / "ic_launcher.png", optimize=True)

        round_icon = legacy.copy()
        round_alpha = Image.composite(
            round_icon.getchannel("A"),
            Image.new("L", (size, size), 0),
            circular_mask(size),
        )
        round_icon.putalpha(round_alpha)
        round_icon.save(output_dir / "ic_launcher_round.png", optimize=True)

    for density, size in FOREGROUND_SIZES.items():
        output_dir = res_root / f"mipmap-{density}"
        inner_size = int(round(size * 0.84))
        foreground_symbol = foreground_master.resize(
            (inner_size, inner_size),
            Image.Resampling.LANCZOS,
        )
        foreground = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        offset = (size - inner_size) // 2
        foreground.alpha_composite(foreground_symbol, (offset, offset))
        foreground.save(output_dir / "ic_launcher_foreground.png", optimize=True)


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit("usage: generate-launcher-icons.py SOURCE_PNG PROJECT_ROOT")

    source_path = Path(sys.argv[1]).resolve()
    project_root = Path(sys.argv[2]).resolve()
    save_icons(source_path, project_root)


if __name__ == "__main__":
    main()
