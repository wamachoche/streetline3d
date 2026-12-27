#!/usr/bin/env python3
"""Make the wamachoche launcher icons (spider-web logo) for the Mindustry debug APK.

Run from the repo root: python3 branding/make_logo.py
Writes PNGs under branding/res/mipmap-*/ plus one preview at branding/logo-512.png.
"""
import math
import os

from PIL import Image, ImageDraw

BG = (16, 21, 28, 255)      # dark navy/black
WEB = (224, 106, 59, 255)   # orange
SS = 4                      # supersample factor

LEGACY_SIZES = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
FOREGROUND_SIZES = {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}


def bezier(p0, p1, p2, steps=24):
    pts = []
    for i in range(steps + 1):
        t = i / steps
        a = (1 - t) ** 2
        b = 2 * (1 - t) * t
        c = t ** 2
        pts.append((a * p0[0] + b * p1[0] + c * p2[0], a * p0[1] + b * p1[1] + c * p2[1]))
    return pts


def draw_web(img, cx, cy, radius, color):
    """Draw an 8-spoke spider web centered at (cx, cy)."""
    size = min(img.size)
    d = ImageDraw.Draw(img)
    width = max(2, round(radius * 0.05))
    spokes = 8
    angles = [math.radians(90 - k * (360 / spokes)) for k in range(spokes)]

    # radial threads
    inner = radius * 0.06
    for a in angles:
        p0 = (cx + inner * math.cos(a), cy - inner * math.sin(a))
        p1 = (cx + radius * math.cos(a), cy - radius * math.sin(a))
        d.line([p0, p1], fill=color, width=width, joint="curve")
        d.ellipse([p1[0] - width / 2, p1[1] - width / 2, p1[0] + width / 2, p1[1] + width / 2], fill=color)

    # small hub ring at the center
    for r in (inner * 1.6, inner * 3.0):
        box = [cx - r, cy - r, cx + r, cy + r]
        d.ellipse(box, outline=color, width=width)

    # curved strands between spokes
    for frac in (0.24, 0.42, 0.60, 0.78, 0.96):
        r = radius * frac
        for k in range(spokes):
            a1 = angles[k]
            a2 = angles[(k + 1) % spokes]
            mid = a1 + (a2 - a1) / 2 if a2 < a1 else a1 + (a2 + 2 * math.pi - a1) / 2
            p1 = (cx + r * math.cos(a1), cy - r * math.sin(a1))
            p2 = (cx + r * math.cos(a2), cy - r * math.sin(a2))
            c = (cx + r * 0.74 * math.cos(mid), cy - r * 0.74 * math.sin(mid))
            d.line(bezier(p1, c, p2), fill=color, width=width, joint="curve")

    # round off the outer strand tips
    for frac in (0.96,):
        r = radius * frac
        for a in angles:
            p = (cx + r * math.cos(a), cy - r * math.sin(a))
            d.ellipse([p[0] - width / 2, p[1] - width / 2, p[0] + width / 2, p[1] + width / 2], fill=color)


def make_legacy(size):
    """Full-bleed rounded-square icon: dark background + orange web."""
    S = size * SS
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    radius = round(S * 0.22)
    d.rounded_rectangle([0, 0, S - 1, S - 1], radius=radius, fill=BG)
    draw_web(img, S / 2, S / 2, S * 0.34, WEB)
    return img.resize((size, size), Image.LANCZOS)


def make_foreground(size):
    """Transparent adaptive-icon foreground; web stays inside the 66dp safe zone."""
    S = size * SS
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    draw_web(img, S / 2, S / 2, S * 0.244, WEB)  # 66/108 * 0.40 safe radius
    return img.resize((size, size), Image.LANCZOS)


def main():
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "res")
    for dens, size in LEGACY_SIZES.items():
        folder = os.path.join(root, f"mipmap-{dens}")
        os.makedirs(folder, exist_ok=True)
        icon = make_legacy(size)
        icon.save(os.path.join(folder, "ic_launcher.png"))
        icon.save(os.path.join(folder, "ic_launcher_round.png"))
    for dens, size in FOREGROUND_SIZES.items():
        folder = os.path.join(root, f"mipmap-{dens}")
        os.makedirs(folder, exist_ok=True)
        make_foreground(size).save(os.path.join(folder, "ic_launcher_foreground.png"))

    anydpi = os.path.join(root, "mipmap-anydpi-v26")
    os.makedirs(anydpi, exist_ok=True)
    adaptive = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '    <background android:drawable="@color/ic_launcher_background"/>\n'
        '    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n'
        '</adaptive-icon>\n'
    )
    for name in ("ic_launcher.xml", "ic_launcher_round.xml"):
        with open(os.path.join(anydpi, name), "w") as f:
            f.write(adaptive)

    colors = os.path.join(root, "values")
    os.makedirs(colors, exist_ok=True)
    with open(os.path.join(colors, "branding_colors.xml"), "w") as f:
        f.write(
            '<?xml version="1.0" encoding="utf-8"?>\n'
            '<resources>\n'
            '    <color name="ic_launcher_background">#10151C</color>\n'
            '</resources>\n'
        )

    preview = make_legacy(512)
    preview.save(os.path.join(os.path.dirname(os.path.abspath(__file__)), "logo-512.png"))
    print("icons written to", root)


if __name__ == "__main__":
    main()
