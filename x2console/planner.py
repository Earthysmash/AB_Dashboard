"""Console path planner: A* on the robot's saved 2D map, run on the PC.

- The map PNG (white = unexplored, light grey = free, grey = wall) becomes a 0.1 m grid. Walls AND unexplored
  cells are blocked, then inflated by the robot radius + margin (X2 footprint radius about 0.39 m).
- A* (8-connected, octile) with an extra cost near walls, so routes keep to the middle of corridors.
- The path is pulled tight into a few straight legs and turned into via-points (x, y, heading). The console sends
  them one by one to the robot's own navigation (PlanningNaviToPose2D), which still avoids people and obstacles
  locally - this planner only decides the route.

Pure Python (no numpy): a 32 x 55 m map plans in about a second.
"""
import heapq
import io
import math

from PIL import Image

from .mapview import m_to_px, px_to_m

CELL_M = 0.1
SQ2 = math.sqrt(2)
LETHAL = -1


class PlanError(Exception):
    pass


class Grid:
    def __init__(self, png, meta, inflate_m=0.45, prefer_m=1.0):
        self.meta = meta
        self.f = f = max(1, round(meta["res"] * CELL_M))          # map pixels per cell (2 on the X2: 20 px/m)
        lum = Image.open(io.BytesIO(png)).convert("L")
        wall = lum.point(lambda v: 255 if v <= 205 else 0)          # same thresholds as mapview.recolor
        unknown = lum.point(lambda v: 255 if v > 250 else 0)
        if f > 1:
            wall, unknown = wall.reduce(f), unknown.reduce(f)        # box average per cell
        self.w, self.h = wall.size
        wb, ub = wall.tobytes(), unknown.tobytes()
        n = self.w * self.h
        blocked = [wb[i] > 0 or ub[i] > 127 for i in range(n)]
        self.dist = self._distance(blocked)                         # metres to the nearest blocked cell
        self.inflate_m, self.prefer_m = inflate_m, max(prefer_m, inflate_m + CELL_M)
        span = self.prefer_m - inflate_m
        self.cost = [LETHAL if d < inflate_m else 1.0 + (4.0 * ((self.prefer_m - d) / span) ** 2 if d < self.prefer_m else 0.0)
                     for d in self.dist]

    # 3-4 chamfer distance transform (close to Euclidean), two passes
    def _distance(self, blocked):
        w, h, big = self.w, self.h, 10 ** 9
        d = [0 if b else big for b in blocked]
        for y in range(h):
            row = y * w
            for x in range(w):
                i = row + x
                v = d[i]
                if v == 0:
                    continue
                if x > 0:
                    v = min(v, d[i - 1] + 3)
                if y > 0:
                    j = i - w
                    v = min(v, d[j] + 3)
                    if x > 0:
                        v = min(v, d[j - 1] + 4)
                    if x < w - 1:
                        v = min(v, d[j + 1] + 4)
                d[i] = v
        for y in range(h - 1, -1, -1):
            row = y * w
            for x in range(w - 1, -1, -1):
                i = row + x
                v = d[i]
                if v == 0:
                    continue
                if x < w - 1:
                    v = min(v, d[i + 1] + 3)
                if y < h - 1:
                    j = i + w
                    v = min(v, d[j] + 3)
                    if x < w - 1:
                        v = min(v, d[j + 1] + 4)
                    if x > 0:
                        v = min(v, d[j - 1] + 4)
                d[i] = v
        return [v * CELL_M / 3.0 if v < big else 99.0 for v in d]

    # ---------------------------------------------------------------- coords
    def to_cell(self, x, y):
        u, v = m_to_px(x, y, self.meta)
        return int(u // self.f), int(v // self.f)

    def to_m(self, cx, cy):
        return px_to_m((cx + 0.5) * self.f, (cy + 0.5) * self.f, self.meta)

    def inside(self, cx, cy):
        return 0 <= cx < self.w and 0 <= cy < self.h

    def free(self, cx, cy):
        return self.inside(cx, cy) and self.cost[cy * self.w + cx] != LETHAL

    def nearest_free(self, cx, cy, max_m):
        """Closest non-lethal cell within max_m (the robot may stand closer to a wall than the margin)."""
        if self.free(cx, cy):
            return cx, cy
        r = int(max_m / CELL_M)
        best = None
        for dy in range(-r, r + 1):
            for dx in range(-r, r + 1):
                d2 = dx * dx + dy * dy
                if d2 <= r * r and self.free(cx + dx, cy + dy) and (best is None or d2 < best[0]):
                    best = (d2, cx + dx, cy + dy)
        return (best[1], best[2]) if best else None

    # ------------------------------------------------------------------- A*
    def astar(self, start, goal):
        w, cost = self.w, self.cost
        s, g = start[1] * w + start[0], goal[1] * w + goal[0]
        gx, gy = goal
        INF = float("inf")
        best = {s: 0.0}
        came = {}
        heap = [(0.0, s)]
        steps = ((1, 0, 1.0), (-1, 0, 1.0), (0, 1, 1.0), (0, -1, 1.0), (1, 1, SQ2), (1, -1, SQ2), (-1, 1, SQ2), (-1, -1, SQ2))
        closed = set()
        while heap:
            _, i = heapq.heappop(heap)
            if i == g:
                break
            if i in closed:
                continue
            closed.add(i)
            x, y = i % w, i // w
            gi = best[i]
            for dx, dy, step in steps:
                nx, ny = x + dx, y + dy
                if not (0 <= nx < w and 0 <= ny < self.h):
                    continue
                j = ny * w + nx
                c = cost[j]
                if c == LETHAL or j in closed:
                    continue
                if dx and dy and (cost[y * w + nx] == LETHAL or cost[ny * w + x] == LETHAL):
                    continue                                    # no corner cutting
                ng = gi + step * c
                if ng < best.get(j, INF):
                    best[j] = ng
                    came[j] = i
                    ax, ay = abs(nx - gx), abs(ny - gy)
                    heapq.heappush(heap, (ng + (ax + ay) + (SQ2 - 2) * min(ax, ay), j))
        if g not in best:
            return None
        path, i = [g], g
        while i != s:
            i = came[i]
            path.append(i)
        return [(i % w, i // w) for i in reversed(path)]

    def clear_line(self, a, b, min_m):
        """Every cell on the straight line a-b is at least min_m from walls."""
        (x0, y0), (x1, y1) = a, b
        n = max(abs(x1 - x0), abs(y1 - y0))
        for k in range(n + 1):
            t = k / n if n else 0.0
            x, y = round(x0 + (x1 - x0) * t), round(y0 + (y1 - y0) * t)
            if not self.inside(x, y) or self.dist[y * self.w + x] < min_m:
                return False
        return True

    def simplify(self, cells):
        """String pulling: keep only the corners needed for straight, clear legs."""
        out, i = [cells[0]], 0
        margin = self.inflate_m + 0.15
        while i < len(cells) - 1:
            j = len(cells) - 1
            while j > i + 1 and not self.clear_line(cells[i], cells[j], margin):
                j -= 1
            out.append(cells[j])
            i = j
        return out


def plan(grid: Grid, start, goal, via_max_m=10.0, via_min_m=1.0):
    """start/goal = (x, y, yaw) in map metres. Returns dict with path, via-points and length."""
    sc = grid.to_cell(start[0], start[1])
    gc = grid.to_cell(goal[0], goal[1])
    if not grid.inside(*gc):
        raise PlanError("The waypoint is outside the map")
    if not grid.inside(*sc):
        raise PlanError("The robot position is outside the map - set it on the map first")
    s2 = grid.nearest_free(*sc, max_m=1.0)
    if s2 is None:
        raise PlanError("The robot position is inside a wall or unexplored area - set it on the map again")
    g2 = grid.nearest_free(*gc, max_m=0.35)
    if g2 is None:
        raise PlanError("The waypoint is too close to a wall or outside the explored area - move it into open space")
    cells = grid.astar(s2, g2)
    if cells is None:
        raise PlanError("No route: the waypoint cannot be reached from the robot position on this map")
    corners = [grid.to_m(*c) for c in grid.simplify(cells)]
    corners[-1] = (goal[0], goal[1]) if g2 == gc else corners[-1]
    # via-points: split long legs, drop points that crowd the next one
    pts = [corners[0]]
    for a, b in zip(corners, corners[1:]):
        dist = math.hypot(b[0] - a[0], b[1] - a[1])
        k = max(1, math.ceil(dist / via_max_m))
        for t in range(1, k + 1):
            pts.append((a[0] + (b[0] - a[0]) * t / k, a[1] + (b[1] - a[1]) * t / k))
    via, last = [], pts[0]
    for p in pts[1:-1]:
        if math.hypot(pts[-1][0] - p[0], pts[-1][1] - p[1]) >= via_min_m and math.hypot(last[0] - p[0], last[1] - p[1]) >= via_min_m:
            via.append(p)
            last = p
    via.append(pts[-1])
    out = []
    for k, (x, y) in enumerate(via):
        if k == len(via) - 1:
            yaw = goal[2]
        else:
            nx, ny = via[k + 1]
            yaw = math.atan2(ny - y, nx - x)
        out.append((round(x, 3), round(y, 3), round(yaw, 4)))
    path = [grid.to_m(*c) for c in cells]
    length = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(path, path[1:]))
    step = max(1, len(path) // 400)
    return {"path": [(round(x, 2), round(y, 2)) for x, y in path[::step] + [path[-1]]],
            "via": out, "length": round(length, 2), "snapped_start": s2 != sc, "snapped_goal": g2 != gc}
