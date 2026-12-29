#!/usr/bin/env python3
"""Extract lightweight AI-chan skin WebP assets and extension icons.

Source repository: ../ai-chan-sheets (or pass --source <path>)
Outputs:
  - public/skins/<id>/{avatar,hero,idle,translating,done,error}.webp
  - public/icons/icon-{16,48,128}.png
  - Optional visual QA contact sheet (--contact-sheet <path>)
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Dict, Tuple

from PIL import Image, ImageDraw, ImageFilter

Image.MAX_IMAGE_PIXELS = None

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent
DEFAULT_SOURCE = PROJECT_ROOT.parent / "ai-chan-sheets"
SKINS_OUT = PROJECT_ROOT / "public" / "skins"
ICONS_OUT = PROJECT_ROOT / "public" / "icons"

# Matches make_native_slices.py in ai-chan-sheets
SECTION_TOP_MARGIN = 30
CELL_X_MARGIN = 40

WHITE_RGBA = (255, 255, 255, 255)

# Expression ID mapping: B01=自然微笑, B07=认真, B06=闭眼轻笑/笑眯眯, B08=委屈
MOOD_PREFIXES = {
    "idle": "B01",
    "translating": "B07",
    "done": "B06",
    "error": "B08",
}

# Per-character crop configs
# expr_box: (cx_frac, cy_frac, side_frac_of_width) centered on face+hair+ears/horns
# Optional expr_overrides: {prefix: (cx, cy, side_frac)}
# hero_file: relative path under 参考原图/<folder>/
# hero_crop: normalized (x0, y0, x1, y1) inside hero source image (upper-body/portrait)
CHARACTERS: Dict[str, dict] = {
    "gemini": {
        "folder": "10_Gemini娘",
        "avatar_box": (0.50, 0.34, 0.88),
        "expr_box": (0.50, 0.35, 0.90),
        "hero_file": "原图_立绘_四角星猫耳.jpg",
        "hero_crop": (0.04, 0.02, 0.98, 0.72),
    },
    "deepseek": {
        "folder": "03_DeepSeek娘_鲸鱼娘",
        "avatar_box": (0.50, 0.37, 0.98),
        "expr_box": (0.50, 0.37, 0.94),
        "expr_overrides": {
            # DeepSeek B01 is slightly narrower/taller (1086x1448 vs ~1152x1366)
            "B01": (0.50, 0.37, 1.00),
        },
        "hero_file": "原图_立绘_鲸鱼女仆.png",
        "hero_crop": (0.00, 0.01, 1.00, 0.77),
    },
    "claude": {
        "folder": "11_Claude娘_Anthropic",
        "avatar_box": (0.50, 0.31, 0.80),
        "expr_box": (0.50, 0.32, 0.82),
        "hero_file": "原图_立绘_橘发持书.jpg",
        "hero_crop": (0.06, 0.00, 0.94, 0.66),
    },
    "gpt": {
        "folder": "02_GPT娘_白龙娘",
        "avatar_box": (0.50, 0.41, 0.92),
        "expr_box": (0.50, 0.40, 0.90),
        "hero_file": "原图_立绘_白龙唤云.jpg",
        "hero_crop": (0.00, 0.00, 1.00, 0.72),
    },
    "qwen": {
        "folder": "05_通义千问娘_Qwen",
        "avatar_box": (0.49, 0.33, 0.90),
        "expr_box": (0.50, 0.32, 0.86),
        "hero_file": "原图_立绘_全身.jpg",
        "hero_crop": (0.06, 0.02, 0.94, 0.66),
    },
    "kimi": {
        "folder": "06_Kimi娘_Moonshot",
        "avatar_box": (0.51, 0.33, 0.90),
        "expr_box": (0.50, 0.33, 0.88),
        "hero_file": "原图_立绘_全身.png",
        "hero_crop": (0.04, 0.02, 1.00, 0.73),
    },
    "grok": {
        "folder": "09_Grok娘_xAI",
        "avatar_box": (0.50, 0.33, 0.84),
        "expr_box": (0.50, 0.34, 0.86),
        # Use 4K dark moonlit wallpaper cropped to a dramatic portrait around Grok & X-axe
        "hero_file": "原图_4K壁纸_友善的吸血鬼.png",
        "hero_crop": (0.43, 0.04, 0.85, 0.96),
    },
    "muse": {
        "folder": "19_Muse娘_Meta_AI",
        "avatar_box": (0.50, 0.41, 0.80),
        "expr_box": (0.50, 0.41, 0.76),
        "hero_file": "来源原图_挥手.png",
        "hero_crop": (0.02, 0.00, 0.96, 0.74),
    },
}


def load_rgb_on_white(path: Path) -> Image.Image:
    """Safely composite RGBA/LA/palette-alpha PNG onto solid white before RGB."""
    with Image.open(path) as im:
        if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
            rgba = im.convert("RGBA")
            bg = Image.new("RGBA", rgba.size, WHITE_RGBA)
            return Image.alpha_composite(bg, rgba).convert("RGB")
        return im.convert("RGB")


def crop_square_padded(
    im: Image.Image, cx_frac: float, cy_frac: float, side_frac_w: float, out_size: int
) -> Image.Image:
    """Crop a square centered at (cx_frac*w, cy_frac*h), padding out-of-bounds with white."""
    w, h = im.size
    side = int(round(w * side_frac_w))
    cx = w * cx_frac
    cy = h * cy_frac
    x0 = int(round(cx - side / 2))
    y0 = int(round(cy - side / 2))
    x1 = x0 + side
    y1 = y0 + side

    canvas = Image.new("RGB", (side, side), (255, 255, 255))
    sx0 = max(0, x0)
    sy0 = max(0, y0)
    sx1 = min(w, x1)
    sy1 = min(h, y1)
    if sx1 > sx0 and sy1 > sy0:
        region = im.crop((sx0, sy0, sx1, sy1))
        canvas.paste(region, (sx0 - x0, sy0 - y0))
        region.close()
    resized = canvas.resize((out_size, out_size), Image.Resampling.LANCZOS)
    canvas.close()
    return resized


def crop_hero(im: Image.Image, norm_box: Tuple[float, float, float, float], max_dim: int = 480) -> Image.Image:
    """Crop portrait upper-body hero and fit within max_dim preserving aspect ratio."""
    w, h = im.size
    x0 = max(0, int(round(norm_box[0] * w)))
    y0 = max(0, int(round(norm_box[1] * h)))
    x1 = min(w, int(round(norm_box[2] * w)))
    y1 = min(h, int(round(norm_box[3] * h)))
    cropped = im.crop((x0, y0, x1, y1))
    cw, ch = cropped.size
    scale = min(max_dim / ch, 400 / cw, 1.0)
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    out = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    cropped.close()
    return out


def extract_expressions(source_root: Path, folder: str) -> Dict[str, Image.Image]:
    """Load B01..B08 expression assets using individual PNGs when present, else native slice."""
    sdir = source_root / "设定图" / folder
    indiv_dir = sdir / "02_表情"
    results: Dict[str, Image.Image] = {}

    if indiv_dir.is_dir():
        for prefix in set(MOOD_PREFIXES.values()):
            matches = sorted(indiv_dir.glob(f"{prefix}_*.png"))
            if matches:
                results[prefix] = load_rgb_on_white(matches[0])

    missing = [p for p in set(MOOD_PREFIXES.values()) if p not in results]
    if missing:
        idx = json.loads((sdir / "拼接布局与素材索引.json").read_text(encoding="utf-8"))
        secs = sorted(idx["sections"], key=lambda s: (s["y"], s.get("x", 0)))
        b_sec = next(s for s in secs if s["group"] == "02_表情")
        b_ps = [p for p in idx["placements"] if p["group"] == "02_表情"]
        b_top = max(0, b_sec["y"] - SECTION_TOP_MARGIN)
        b_x0 = max(0, min(p["cell"][0] for p in b_ps) - CELL_X_MARGIN)

        slice_path = sdir / "原图切片" / "横版完整设定图_02_表情_原图.png"
        slice_im = load_rgb_on_white(slice_path)
        try:
            for prefix in missing:
                pl = next(p for p in b_ps if p["id"].startswith(prefix))
                box = (
                    pl["x"] - b_x0,
                    pl["y"] - b_top,
                    pl["x"] - b_x0 + pl["width"],
                    pl["y"] - b_top + pl["height"],
                )
                results[prefix] = slice_im.crop(box)
        finally:
            slice_im.close()

    return results


def make_gradient_ring(size: int, border_px: int) -> Image.Image:
    """Create a sleek Gemini star-spark purple-blue -> lavender -> gold gradient ring."""
    ring = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    px = ring.load()
    c0 = (99, 102, 241)   # indigo-violet
    c1 = (139, 92, 246)   # star purple
    c2 = (234, 179, 8)    # star gold
    cx = (size - 1) / 2.0
    cy = (size - 1) / 2.0
    outer_r = size / 2.0 - 0.5
    inner_r = outer_r - border_px
    for y in range(size):
        for x in range(size):
            dx = x - cx
            dy = y - cy
            d = (dx * dx + dy * dy) ** 0.5
            if inner_r - 1.0 <= d <= outer_r + 1.0:
                t = max(0.0, min(1.0, (x + y) / (2.0 * (size - 1))))
                if t < 0.65:
                    u = t / 0.65
                    r = int(round(c0[0] + (c1[0] - c0[0]) * u))
                    g = int(round(c0[1] + (c1[1] - c0[1]) * u))
                    b = int(round(c0[2] + (c1[2] - c0[2]) * u))
                else:
                    u = (t - 0.65) / 0.35
                    r = int(round(c1[0] + (c2[0] - c1[0]) * u))
                    g = int(round(c1[1] + (c2[1] - c1[1]) * u))
                    b = int(round(c1[2] + (c2[2] - c1[2]) * u))
                alpha = 1.0
                if d > outer_r:
                    alpha = max(0.0, 1.0 - (d - outer_r))
                elif d < inner_r:
                    alpha = max(0.0, 1.0 - (inner_r - d))
                px[x, y] = (r, g, b, int(round(alpha * 255)))
    return ring


def build_icons(gemini_expr: Image.Image) -> None:
    """Generate crisp circular Gemini-chan badge icons at 128, 48, and 16 px."""
    ICONS_OUT.mkdir(parents=True, exist_ok=True)
    # Render master at 512px (4x supersampling) for razor-sharp downsampling
    master_size = 512
    face = crop_square_padded(gemini_expr, 0.50, 0.35, 0.72, master_size).convert("RGBA")

    # Subtle lavender radial tint behind edges
    bg = Image.new("RGBA", (master_size, master_size), (245, 242, 255, 255))
    mask = Image.new("L", (master_size, master_size), 0)
    mdraw = ImageDraw.Draw(mask)
    inset = 20
    mdraw.ellipse([inset, inset, master_size - inset - 1, master_size - inset - 1], fill=255)

    # Composite portrait inside circle
    master = Image.new("RGBA", (master_size, master_size), (0, 0, 0, 0))
    inner = Image.alpha_composite(bg, face)
    master.paste(inner, (0, 0), mask)

    # Sleek Gemini purple-to-gold ring
    ring = make_gradient_ring(master_size, border_px=34)
    master = Image.alpha_composite(master, ring)

    # Small crisp 4-point star spark badge tucked cleanly inside bottom-right corner
    star_cx, star_cy = 408, 408
    outer, inner_s = 56, 18
    halo = Image.new("RGBA", (master_size, master_size), (0, 0, 0, 0))
    hdraw = ImageDraw.Draw(halo)
    hdraw.ellipse([star_cx - 60, star_cy - 60, star_cx + 60, star_cy + 60], fill=(255, 255, 255, 248))
    hdraw.ellipse([star_cx - 60, star_cy - 60, star_cx + 60, star_cy + 60], outline=(139, 92, 246, 220), width=6)
    pts = [
        (star_cx, star_cy - outer),
        (star_cx + inner_s * 0.70, star_cy - inner_s * 0.70),
        (star_cx + outer, star_cy),
        (star_cx + inner_s * 0.70, star_cy + inner_s * 0.70),
        (star_cx, star_cy + outer),
        (star_cx - inner_s * 0.70, star_cy + inner_s * 0.70),
        (star_cx - outer, star_cy),
        (star_cx - inner_s * 0.70, star_cy - inner_s * 0.70),
    ]
    hdraw.polygon(pts, fill=(109, 74, 232, 255))
    master = Image.alpha_composite(master, halo)

    for sz in (128, 48, 16):
        out = master.resize((sz, sz), Image.Resampling.LANCZOS)
        if sz == 16:
            out = out.filter(ImageFilter.UnsharpMask(radius=0.8, percent=70, threshold=4))
        out.save(ICONS_OUT / f"icon-{sz}.png", optimize=True)


def build_contact_sheet(out_path: Path) -> None:
    """Create a comprehensive visual QA sheet showing all skins + circle mask + icons."""
    skins = list(CHARACTERS.keys())
    col_labels = ["avatar (sq)", "avatar (ball)", "hero", "idle", "translating", "done", "error"]
    col_w = 176
    hero_w = 196
    row_h = 204
    header_h = 46
    left_w = 124
    icon_strip_h = 166
    widths = [col_w, col_w, hero_w, col_w, col_w, col_w, col_w]
    total_w = left_w + sum(widths) + 20
    total_h = header_h + len(skins) * row_h + icon_strip_h + 16

    canvas = Image.new("RGB", (total_w, total_h), (242, 243, 247))
    draw = ImageDraw.Draw(canvas)

    # Column headers
    x = left_w
    for label, cw in zip(col_labels, widths):
        draw.text((x + 12, 16), label, fill=(30, 32, 48))
        x += cw

    for r, sid in enumerate(skins):
        y0 = header_h + r * row_h
        is_dark = sid == "grok"
        row_bg = (28, 20, 28) if is_dark else (255, 255, 255)
        fg_txt = (244, 224, 182) if is_dark else (30, 32, 48)
        draw.rectangle([4, y0 + 2, total_w - 4, y0 + row_h - 4], fill=row_bg, outline=(210, 214, 224))
        draw.text((16, y0 + 88), sid.upper(), fill=fg_txt)

        sdir = SKINS_OUT / sid
        files = [
            sdir / "avatar.webp",
            sdir / "avatar.webp",
            sdir / "hero.webp",
            sdir / "idle.webp",
            sdir / "translating.webp",
            sdir / "done.webp",
            sdir / "error.webp",
        ]
        x = left_w
        for c, (fp, cw) in enumerate(zip(files, widths)):
            im = Image.open(fp).convert("RGBA")
            if c == 1:
                # Circular floating ball preview with border ring
                sz = 148
                thumb = im.resize((sz, sz), Image.Resampling.LANCZOS)
                mask = Image.new("L", (sz, sz), 0)
                ImageDraw.Draw(mask).ellipse([2, 2, sz - 3, sz - 3], fill=255)
                px = x + (cw - sz) // 2
                py = y0 + (row_h - sz) // 2
                canvas.paste(thumb.convert("RGB"), (px, py), mask)
                ring_col = (212, 168, 72) if is_dark else (120, 108, 220)
                draw.ellipse([px + 1, py + 1, px + sz - 2, py + sz - 2], outline=ring_col, width=3)
            elif c == 2:
                # Hero portrait preview
                thumb = im.copy()
                thumb.thumbnail((cw - 16, row_h - 18), Image.Resampling.LANCZOS)
                px = x + (cw - thumb.width) // 2
                py = y0 + (row_h - thumb.height) // 2
                canvas.paste(thumb.convert("RGB"), (px, py))
                draw.rectangle([px, py, px + thumb.width, py + thumb.height], outline=(190, 195, 208))
            else:
                sz = 160
                thumb = im.resize((sz, sz), Image.Resampling.LANCZOS)
                px = x + (cw - sz) // 2
                py = y0 + (row_h - sz) // 2
                canvas.paste(thumb.convert("RGB"), (px, py))
                draw.rectangle([px, py, px + sz, py + sz], outline=(190, 195, 208))
            im.close()
            x += cw

    # Icons preview strip on both light and dark backgrounds
    iy = header_h + len(skins) * row_h + 10
    draw.rectangle([10, iy, total_w // 2 - 6, iy + icon_strip_h - 12], fill=(255, 255, 255), outline=(210, 214, 224))
    draw.rectangle([total_w // 2 + 6, iy, total_w - 10, iy + icon_strip_h - 12], fill=(26, 27, 34), outline=(60, 64, 78))
    draw.text((28, iy + 12), "EXTENSION ICONS (light bg)", fill=(30, 32, 48))
    draw.text((total_w // 2 + 24, iy + 12), "EXTENSION ICONS (dark bg)", fill=(230, 232, 240))
    for base_x in (40, total_w // 2 + 36):
        cur_x = base_x
        for sz in (128, 48, 16):
            icon = Image.open(ICONS_OUT / f"icon-{sz}.png").convert("RGBA")
            canvas.paste(icon, (cur_x, iy + 36 + (128 - sz) // 2), icon)
            cur_x += sz + 36

    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path)
    print(f"CONTACT_SHEET: {out_path} ({canvas.width}x{canvas.height})")


def main() -> None:
    parser = argparse.ArgumentParser(description="Extract AI-chan skin WebP assets.")
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="Path to ai-chan-sheets repo")
    parser.add_argument("--contact-sheet", type=Path, default=None, help="Optional QA contact sheet PNG path")
    parser.add_argument("--quality", type=int, default=82, help="WebP quality for hero/moods")
    parser.add_argument("--avatar-quality", type=int, default=84, help="WebP quality for avatars")
    args = parser.parse_args()

    SKINS_OUT.mkdir(parents=True, exist_ok=True)
    total_bytes = 0
    gemini_idle_src = None

    for sid, cfg in CHARACTERS.items():
        sdir = SKINS_OUT / sid
        sdir.mkdir(parents=True, exist_ok=True)
        exprs = extract_expressions(args.source, cfg["folder"])

        # Avatar from B01 (natural smile)
        b01 = exprs["B01"]
        if sid == "gemini":
            gemini_idle_src = b01.copy()
        av_cx, av_cy, av_side = cfg["avatar_box"]
        avatar = crop_square_padded(b01, av_cx, av_cy, av_side, 160)
        av_path = sdir / "avatar.webp"
        avatar.save(av_path, "WEBP", quality=args.avatar_quality, method=6)
        avatar.close()

        # Mood expressions
        overrides = cfg.get("expr_overrides", {})
        for mood, prefix in MOOD_PREFIXES.items():
            cx, cy, side = overrides.get(prefix, cfg["expr_box"])
            cropped = crop_square_padded(exprs[prefix], cx, cy, side, 160)
            out_p = sdir / f"{mood}.webp"
            cropped.save(out_p, "WEBP", quality=args.quality, method=6)
            cropped.close()

        for im in exprs.values():
            im.close()

        # Hero portrait
        hero_src_path = args.source / "参考原图" / cfg["folder"] / cfg["hero_file"]
        hero_src = load_rgb_on_white(hero_src_path)
        hero = crop_hero(hero_src, cfg["hero_crop"], max_dim=480)
        hero_src.close()
        hero_p = sdir / "hero.webp"
        hero.save(hero_p, "WEBP", quality=args.quality, method=6)
        hero_size = hero.size
        hero.close()

        skin_bytes = sum(p.stat().st_size for p in sdir.glob("*.webp"))
        total_bytes += skin_bytes
        print(f"  {sid:10s}: hero={hero_size[0]}x{hero_size[1]}, dir={skin_bytes / 1024:.1f} KB")

    assert gemini_idle_src is not None
    build_icons(gemini_idle_src)
    gemini_idle_src.close()

    icon_bytes = sum(p.stat().st_size for p in ICONS_OUT.glob("icon-*.png"))
    print(f"TOTAL public/skins: {total_bytes / 1024:.1f} KB ({total_bytes / (1024 * 1024):.2f} MB)")
    print(f"TOTAL public/icons: {icon_bytes / 1024:.1f} KB")

    if args.contact_sheet:
        build_contact_sheet(args.contact_sheet)


if __name__ == "__main__":
    main()
