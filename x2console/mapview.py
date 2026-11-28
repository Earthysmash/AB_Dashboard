"""Map image helpers: recolour AgiBot map PNGs, convert pixels <-> metres, draw SVG overlays, LiDAR view.

AgiBot 2D maps use three colours: white = unexplored, (224,229,241) = free, (157,166,189) = wall.
Pixel <-> map metres (AimDK convention, y up in metres, v down in pixels):
    u = origin_x + x * res        v = origin_y - y * res        (res = pixels per metre, 20 on the X2)
"""
import io
import math

from PIL import Image, ImageDraw

UNKNOWN, FREE, WALL = (22, 27, 38), (52, 65, 86), (56, 189, 248)
# (unknown, free, wall) per UI theme. "classic" = NiceGUI dark UI; light/dark = React UI (TailAdmin palette),
# where unknown is None = transparent, so the floor plan sits on the page's map background.
PALETTES = {
    "classic": (UNKNOWN, FREE, WALL),
    "light": (None, (255, 255, 255), (70, 95, 255)),
    "dark": (None, (29, 41, 57), (117, 146, 255)),
}


def recolor(png_bytes, palette="classic"):
    """AgiBot map PNG -> PIL image in the UI's colours (white/light-grey/grey -> unknown/free/wall)."""
    unknown, free, wall = PALETTES.get(palette, PALETTES["classic"])
    lum = Image.open(io.BytesIO(png_bytes)).convert("L")
    idx = lum.point(lambda v: 0 if v > 250 else (1 if v > 205 else 2))
    pal = idx.convert("P")
    pal.putpalette(list(unknown or (0, 0, 0)) + list(free) + list(wall) + [0, 0, 0] * 253)
    if unknown is not None:
        return pal.convert("RGB")
    img = pal.convert("RGBA")
    img.putalpha(idx.point(lambda i: 0 if i == 0 else 255))
    return img


def png_bytes(img):
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=False)
    return buf.getvalue()


def px_to_m(u, v, meta):
    return (u - meta["ox"]) / meta["res"], (meta["oy"] - v) / meta["res"]


def m_to_px(x, y, meta):
    return meta["ox"] + x * meta["res"], meta["oy"] - y * meta["res"]


def _arrow(u, v, yaw, length, color, width):
    return (f'<line x1="{u:.1f}" y1="{v:.1f}" x2="{u + math.cos(yaw) * length:.1f}" y2="{v - math.sin(yaw) * length:.1f}" '
            f'stroke="{color}" stroke-width="{width}" stroke-linecap="round"/>')


def overlay(meta, *, robot=None, path=(), points=(), rooms=(), target=None, pending=None):
    """SVG in image pixel coordinates. robot=(u, v, yaw) in pixels; rooms=[{name, x, y, yaw}] in metres."""
    s = max(meta.get("w", 600), meta.get("h", 600)) / 600.0          # keep marks readable on big maps
    r, sw, fs = 5 * s, 2 * s, 13 * s
    parts = []
    if len(path) > 1:
        pts = " ".join(f"{u:.1f},{v:.1f}" for u, v in path)
        parts.append(f'<polyline points="{pts}" fill="none" stroke="#f59e0b" stroke-width="{sw}" stroke-linejoin="round"/>')
    for u, v in points:
        parts.append(f'<rect x="{u - sw:.1f}" y="{v - sw:.1f}" width="{2 * sw:.1f}" height="{2 * sw:.1f}" fill="#ef4444"/>')
    ou, ov = meta["ox"], meta["oy"]
    parts.append(f'<circle cx="{ou:.1f}" cy="{ov:.1f}" r="{r:.1f}" fill="none" stroke="#22c55e" stroke-width="{sw}"/>')
    for room in rooms:
        u, v = m_to_px(room["x"], room["y"], meta)
        hl = target and room["name"] == target
        color = "#facc15" if hl else "#e879f9"
        parts.append(f'<circle cx="{u:.1f}" cy="{v:.1f}" r="{r * (1.6 if hl else 1.2):.1f}" fill="{color}" stroke="#111827" stroke-width="{sw / 2}"/>')
        parts.append(_arrow(u, v, room.get("yaw", 0), r * 3, color, sw))
        name = str(room["name"]).replace("&", "&amp;").replace("<", "&lt;")
        parts.append(f'<text x="{u + r * 1.8:.1f}" y="{v - r * 1.2:.1f}" fill="{color}" font-size="{fs:.1f}" '
                     f'font-family="sans-serif" stroke="#111827" stroke-width="{sw / 1.5}" paint-order="stroke">{name}</text>')
    if pending:
        u, v = pending
        parts.append(f'<circle cx="{u:.1f}" cy="{v:.1f}" r="{r * 1.4:.1f}" fill="none" stroke="#facc15" stroke-width="{sw}" stroke-dasharray="{sw * 2}"/>')
    if robot:
        u, v, yaw = robot
        parts.append(_arrow(u, v, yaw, r * 4, "#60a5fa", sw * 1.5))
        parts.append(f'<circle cx="{u:.1f}" cy="{v:.1f}" r="{r * 1.4:.1f}" fill="#3b82f6" stroke="#ffffff" stroke-width="{sw}"/>')
    return "".join(parts)


def lidar_image(points, size=420, span=8.0):
    """Top view of LiDAR points (sensor frame: +x forward = up, +y left = left), coloured by height."""
    img = Image.new("RGB", (size, size), (5, 7, 13))
    d = ImageDraw.Draw(img)
    c, k = size / 2, size / 2 / span
    for ring in range(2, int(span) + 1, 2):
        d.ellipse([c - ring * k, c - ring * k, c + ring * k, c + ring * k], outline=(19, 32, 51))
    d.line([c, 0, c, size], fill=(19, 32, 51)); d.line([0, c, size, c], fill=(19, 32, 51))
    for x, y, z in points:
        px, py = c - y * k, c - x * k
        if 0 <= px < size and 0 <= py < size:
            t = max(0.0, min(1.0, (z + 1.5) / 3.0))
            d.point((px, py), fill=(int(40 + 200 * t), int(200 - 80 * t), int(250 - 150 * t)))
    d.polygon([(c, c - 7), (c - 5, c + 5), (c + 5, c + 5)], fill=(239, 68, 68))
    return img
