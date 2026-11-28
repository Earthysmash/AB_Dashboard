import { Maximize2, Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { getJSON, mToPx, pxToM, type LiveOverlay, type MapMeta, type Pose, type Room, type Via } from "../api";
import { useApp } from "../context";
import { cx } from "../util";

/** Where the operator pressed on the map; yaw is set by dragging (null = just a click). */
export type PoseInput = { u: number; v: number; x: number; y: number; yaw: number | null };
export type RoutePreview = { path: [number, number][]; via: Via[] } | null;

type Props = {
  /** a saved map id, "live" for the robot's map while mapping, or null */
  source: string | null;
  rooms?: Room[];
  target?: string | null;
  /** pose input: press = position, drag = heading */
  picking?: boolean;
  onPose?: (p: PoseInput) => void;
  pending?: { u: number; v: number; yaw: number | null } | null;
  /** route preview in metres (from /api/plan) */
  preview?: RoutePreview;
  maxH?: string;
  empty?: ReactNode;
  footer?: (meta: MapMeta) => ReactNode;
};

export const COLORS = {
  room: "#EE46BC", target: "#F79009", robot: "#465FFF", path: "#FD853A", points: "#F04438", origin: "#12B76A",
  route: "#0BA5EC", estimate: "#465FFF",
};

function Arrow({ u, v, yaw, len, color, width }: { u: number; v: number; yaw: number; len: number; color: string; width: number }) {
  const x2 = u + Math.cos(yaw) * len;
  const y2 = v - Math.sin(yaw) * len;
  const head = len * 0.35;
  const a1 = yaw + Math.PI - 0.45;
  const a2 = yaw + Math.PI + 0.45;
  return (
    <g stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" fill="none">
      <line x1={u} y1={v} x2={x2} y2={y2} />
      <polyline points={`${x2 + Math.cos(a1) * head},${y2 - Math.sin(a1) * head} ${x2},${y2} ${x2 + Math.cos(a2) * head},${y2 - Math.sin(a2) * head}`} />
    </g>
  );
}

/** Robot map (saved or live) with waypoints, robot pose, routes and path. Press-and-drag gives a pose with heading. */
export function MapView({ source, rooms = [], target, picking = false, onPose, pending, preview, maxH = "62vh", empty, footer }: Props) {
  const { state, dark } = useApp();
  const theme = dark ? "dark" : "light";
  const [meta, setMeta] = useState<MapMeta | null>(null);
  const [err, setErr] = useState("");
  const [live, setLive] = useState<LiveOverlay | null>(null);
  const [zoom, setZoom] = useState(1);
  const [baseW, setBaseW] = useState(0);
  const [retry, setRetry] = useState(0);
  const [drag, setDrag] = useState<{ u: number; v: number; yaw: number | null; cx: number; cy: number } | null>(null);
  const img = useRef<HTMLImageElement>(null);
  const rtAt = state?.realtime?.at ?? 0;
  const hasRealtime = !!state?.realtime;

  useEffect(() => setZoom(1), [source]);
  useEffect(() => {
    if (!source || source === "live") {
      setMeta(null);
      return;
    }
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    getJSON<MapMeta>(`/api/maps/${source}/meta`)
      .then((m) => {
        if (gone) return;
        setMeta(m);
        setErr("");
      })
      .catch((e) => {
        if (gone) return;
        setErr(e.message);
        timer = setTimeout(() => setRetry((r) => r + 1), 4000); // robot busy or console restarting: try again
      });
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [source, retry]);

  // live overlay: the live map itself, or the robot marker on a saved map (only while the robot sends it)
  useEffect(() => {
    if (source !== "live" && !hasRealtime) {
      setLive(null);
      return;
    }
    getJSON<LiveOverlay>("/api/live/overlay").then(setLive).catch(() => setLive(null));
  }, [source, rtAt, hasRealtime]);

  const isLive = source === "live";
  const m: MapMeta | null = isLive ? (live?.live ? live.meta ?? null : null) : meta;
  const src = !m ? "" : isLive ? `/api/live/image?theme=${theme}&t=${Math.round(rtAt)}` : `/api/maps/${source}/image?theme=${theme}`;

  if (!source || (isLive && !m)) {
    return <div className="map-canvas flex min-h-[260px] items-center justify-center rounded-xl">{empty}</div>;
  }
  if (err) {
    return (
      <div className="map-canvas flex min-h-[260px] items-center justify-center rounded-xl p-6 text-center text-sm text-gray-500 dark:text-gray-400">
        Map not available: {err}
      </div>
    );
  }
  if (!m) {
    return <div className="map-canvas min-h-[260px] animate-pulse rounded-xl" />;
  }

  // robot pose: on the live map directly; on a saved map converted via metres
  let robot: Pose | null = null;
  if (live?.live && live.robot && live.meta) {
    if (isLive) robot = live.robot;
    else {
      const [x, y] = pxToM(live.robot[0], live.robot[1], live.meta);
      const [u, v] = mToPx(x, y, m);
      robot = [u, v, live.robot[2]];
    }
  }
  const onWorking = !isLive && source === state?.working.id;
  const est = onWorking && !robot && state?.pose ? state.pose : null;
  const job = onWorking && state?.job && !state.job.ended ? state.job : null;
  const jobLeg = job?.leg && job.leg.via.length ? job.leg : null;

  const s = Math.max(m.w, m.h) / 600;
  const r = 5 * s;
  const sw = 2 * s;
  const fs = 13 * s;
  const px = (x: number, y: number) => mToPx(x, y, m);
  const line = (pts: [number, number][]) =>
    pts
      .map(([x, y]) => px(x, y))
      .map(([u, v]) => `${u.toFixed(1)},${v.toFixed(1)}`)
      .join(" ");

  const toMap = (e: PointerEvent<HTMLImageElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    return { u: ((e.clientX - b.left) / b.width) * m.w, v: ((e.clientY - b.top) / b.height) * m.h };
  };
  const down = (e: PointerEvent<HTMLImageElement>) => {
    if (!picking || !onPose || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toMap(e);
    setDrag({ ...p, yaw: null, cx: e.clientX, cy: e.clientY });
  };
  const move = (e: PointerEvent<HTMLImageElement>) => {
    if (!drag) return;
    if (Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) < 8) return setDrag({ ...drag, yaw: null });
    const p = toMap(e);
    setDrag({ ...drag, yaw: Math.atan2(-(p.v - drag.v), p.u - drag.u) });
  };
  const up = () => {
    if (!drag || !onPose) return;
    const [x, y] = pxToM(drag.u, drag.v, m);
    onPose({ u: drag.u, v: drag.v, x, y, yaw: drag.yaw });
    setDrag(null);
  };
  const ghost = drag ?? pending ?? null;

  const zoomed = zoom > 1 && baseW > 0;
  return (
    <div>
      <div className="map-canvas relative overflow-auto rounded-xl custom-scrollbar" style={{ maxHeight: `calc(${maxH} + 24px)` }}>
        <div className={cx("flex p-3", zoomed ? "w-max" : "justify-center")}>
          <div className="relative inline-block shrink-0">
            <img
              ref={img}
              src={src}
              alt="Robot map"
              draggable={false}
              onLoad={(e) => zoom === 1 && setBaseW(e.currentTarget.clientWidth)}
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={() => setDrag(null)}
              className={cx("block h-auto touch-none select-none rounded-md", picking && "cursor-crosshair")}
              style={zoomed ? { width: baseW * zoom, maxWidth: "none" } : { maxHeight: maxH, maxWidth: "100%" }}
            />
            <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${m.w} ${m.h}`} preserveAspectRatio="none">
              {isLive && live?.path && live.path.length > 1 && (
                <polyline points={live.path.map(([u, v]) => `${u.toFixed(1)},${v.toFixed(1)}`).join(" ")} fill="none" stroke={COLORS.path} strokeWidth={sw} strokeLinejoin="round" />
              )}
              {isLive && live?.points?.map(([u, v], i) => <rect key={i} x={u - sw} y={v - sw} width={2 * sw} height={2 * sw} fill={COLORS.points} />)}
              <circle cx={m.ox} cy={m.oy} r={r} fill="none" stroke={COLORS.origin} strokeWidth={sw} />

              {/* planned route: the preview, or the leg the robot is on */}
              {[preview, jobLeg].map((leg, k) =>
                leg && leg.path.length > 1 ? (
                  <polyline key={k} points={line(leg.path)} fill="none" stroke={COLORS.route} strokeWidth={sw * 1.4} strokeDasharray={`${sw * 3} ${sw * 2}`} strokeLinejoin="round" opacity={0.9} />
                ) : null,
              )}
              {[preview, jobLeg].map((leg, k) =>
                leg?.via.slice(0, -1).map(([x, y], i) => {
                  const [u, v] = px(x, y);
                  const current = k === 1 && job?.via_i === i;
                  return <circle key={`${k}-${i}`} cx={u} cy={v} r={r * (current ? 1.3 : 0.9)} fill={current ? COLORS.route : "white"} stroke={COLORS.route} strokeWidth={sw} />;
                }),
              )}

              {rooms.map((room) => {
                const [u, v] = px(room.x, room.y);
                const hl = !!target && room.name === target;
                const c = hl ? COLORS.target : COLORS.room;
                return (
                  <g key={room.name}>
                    {hl && <circle cx={u} cy={v} r={r * 3} fill={c} opacity={0.18} />}
                    <Arrow u={u} v={v} yaw={room.yaw ?? 0} len={r * 3.4} color={c} width={sw} />
                    <circle cx={u} cy={v} r={r * (hl ? 1.6 : 1.25)} fill={c} stroke="white" strokeWidth={sw * 0.6} />
                    <text x={u + r * 1.9} y={v - r * 1.2} fontSize={fs} fontWeight={600} fill={c} stroke={dark ? "#0C111D" : "white"} strokeWidth={sw * 1.2} paintOrder="stroke" fontFamily="Outfit, sans-serif">
                      {room.name}
                    </text>
                  </g>
                );
              })}

              {est &&
                (() => {
                  const [u, v] = px(est.x, est.y);
                  return (
                    <g opacity={0.95}>
                      <circle cx={u} cy={v} r={r * 3} fill={COLORS.estimate} opacity={0.1} />
                      <Arrow u={u} v={v} yaw={est.yaw} len={r * 4} color={COLORS.estimate} width={sw * 1.3} />
                      <circle cx={u} cy={v} r={r * 1.4} fill="white" stroke={COLORS.estimate} strokeWidth={sw * 1.3} strokeDasharray={`${sw * 1.5} ${sw}`} />
                    </g>
                  );
                })()}
              {robot && (
                <g>
                  <circle cx={robot[0]} cy={robot[1]} r={r * 3.2} fill={COLORS.robot} opacity={0.16} />
                  <Arrow u={robot[0]} v={robot[1]} yaw={robot[2]} len={r * 4} color={COLORS.robot} width={sw * 1.5} />
                  <circle cx={robot[0]} cy={robot[1]} r={r * 1.5} fill={COLORS.robot} stroke="white" strokeWidth={sw} />
                </g>
              )}
              {ghost && (
                <g>
                  <circle cx={ghost.u} cy={ghost.v} r={r * 1.8} fill="none" stroke={COLORS.target} strokeWidth={sw} strokeDasharray={`${sw * 2}`} />
                  {ghost.yaw !== null && <Arrow u={ghost.u} v={ghost.v} yaw={ghost.yaw} len={r * 5} color={COLORS.target} width={sw * 1.4} />}
                </g>
              )}
            </svg>
          </div>
        </div>
        <div className="absolute right-3 top-3 flex flex-col overflow-hidden rounded-lg border border-gray-200 bg-white shadow-theme-xs dark:border-gray-800 dark:bg-gray-900">
          <button type="button" title="Zoom in" className="flex h-8 w-8 items-center justify-center text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-white/5" onClick={() => setZoom((z) => Math.min(4, z * 1.5))}>
            <Plus className="h-4 w-4" />
          </button>
          <button type="button" title="Zoom out" className="flex h-8 w-8 items-center justify-center border-t border-gray-200 text-gray-500 hover:bg-gray-100 dark:border-gray-800 dark:text-gray-400 dark:hover:bg-white/5" onClick={() => setZoom((z) => Math.max(1, z / 1.5))}>
            <Minus className="h-4 w-4" />
          </button>
          <button type="button" title="Fit" className="flex h-8 w-8 items-center justify-center border-t border-gray-200 text-gray-500 hover:bg-gray-100 dark:border-gray-800 dark:text-gray-400 dark:hover:bg-white/5" onClick={() => setZoom(1)}>
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
        {picking && (
          <div className="pointer-events-none sticky bottom-3 left-0 flex justify-center">
            <span className="rounded-full bg-gray-900/85 px-4 py-1.5 text-theme-xs font-medium text-white shadow-theme-md">
              Press the spot · drag towards the heading · release
            </span>
          </div>
        )}
      </div>
      {footer?.(m)}
    </div>
  );
}

export function Legend({ items }: { items: { color: string; label: string; ring?: boolean }[] }) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
      {items.map((it) => (
        <span key={it.label} className="flex items-center gap-2 text-theme-xs text-gray-500 dark:text-gray-400">
          <span className="h-2.5 w-2.5 rounded-full" style={it.ring ? { border: `2px solid ${it.color}` } : { background: it.color }} />
          {it.label}
        </span>
      ))}
    </div>
  );
}

export const LEGEND = {
  robot: { color: COLORS.robot, label: "Robot" },
  estimate: { color: COLORS.estimate, label: "Robot (estimated)", ring: true },
  room: { color: COLORS.room, label: "Waypoints" },
  target: { color: COLORS.target, label: "Current goal" },
  route: { color: COLORS.route, label: "Planned route" },
  path: { color: COLORS.path, label: "Path walked" },
  points: { color: COLORS.points, label: "Obstacles" },
  origin: { color: COLORS.origin, label: "Map origin", ring: true },
};
