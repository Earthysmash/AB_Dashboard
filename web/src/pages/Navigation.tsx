import { ArrowDown, ArrowUp, Crosshair, Footprints, MapPin, Pause, Pencil, Play, Plus, Route as RouteIcon, Square, Trash2, X } from "lucide-react";
import { useState } from "react";
import { deg, getJSON, send, type Plan, type Room } from "../api";
import { startLabel, useGuide, useRooms, useRoutes, useTour } from "../actions";
import { LEGEND, Legend, MapView, type PoseInput } from "../components/MapView";
import { Modal } from "../components/Overlays";
import { PoseModal } from "../components/PoseForm";
import { Badge, Button, Card, CardHeader, Empty, IconButton, Input, Label, PageHeader, Segmented, type Tone } from "../components/ui";
import { errorToast, useApp } from "../context";
import { cx, fmtSecs } from "../util";

type Mode = "view" | "waypoint" | "pose";

const JOB_TONE: Record<string, Tone> = {
  planning: "primary", running: "primary", paused: "warning", dwell: "info", done: "success", failed: "error", cancelled: "light",
};

function HeadingArrow({ yaw }: { yaw: number }) {
  return (
    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-gray-100 dark:bg-gray-800">
      <svg viewBox="0 0 20 20" className="h-4 w-4" style={{ transform: `rotate(${-deg(yaw)}deg)` }}>
        <path d="M3 10h12M11 6l4 4-4 4" fill="none" stroke="#EE46BC" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export function Navigation() {
  const { state, confirm, run, notify, refresh } = useApp();
  const working = state?.working.id ?? null;
  const [bump, setBump] = useState(0);
  const rooms = useRooms(working, bump);
  const routes = useRoutes(working, bump);
  const guide = useGuide();
  const startTour = useTour();
  const [mode, setMode] = useState<Mode>("view");
  const [input, setInput] = useState<PoseInput | null>(null);
  const [edit, setEdit] = useState<Room | null>(null);
  const [preview, setPreview] = useState<Plan | null>(null);
  const [tour, setTour] = useState<{ old: string | null; name: string; stops: { waypoint: string; dwell: number }[] } | null>(null);
  if (!state) return <PageHeader title="Navigation" />;

  const job = state.job;
  const active = job && !job.ended ? job : null;
  const pose = state.pose;
  const reload = () => setBump((b) => b + 1);

  const call = async (fn: () => Promise<{ message: string }>) => {
    try {
      const r = await fn();
      notify("success", r.message);
      reload();
      refresh();
      return true;
    } catch (e) {
      notify("error", errorToast(e, "Couldn't save the change"));
      return false;
    }
  };

  const showRoute = async (room: Room) => {
    try {
      const p = await getJSON<Plan>(`/api/plan?to=${encodeURIComponent(room.name)}`);
      setPreview(p);
    } catch (e) {
      notify("warning", errorToast(e, `No route to ${room.name}`));
    }
  };

  const del = async (room: Room) => {
    if (await confirm({ title: `Delete waypoint "${room.name}"?`, lines: ["Only removes it from this PC. Tours that use it will need a new stop."], ok: "Delete", danger: true }))
      await call(() => send("DELETE", `/api/rooms?map_id=${working}&name=${encodeURIComponent(room.name)}`));
  };

  const relocalizeHere = async (x: number, y: number, yawDeg: number) => {
    const ok = await confirm({
      title: "Relocalize the robot here?",
      lines: [
        `Position ${x.toFixed(2)} m, ${y.toFixed(2)} m, heading ${yawDeg}° on ${state.working.name}.`,
        "The robot searches for its position on the working map (keep it standing still).",
        "The console uses your position as the start for route planning.",
      ],
      ok: "Relocalize",
    });
    if (ok && (await run("relocalize-at", { x, y, yaw_deg: yawDeg }))) setInput(null);
  };

  const saveTour = async () => {
    if (!tour) return;
    if (await call(() => send("POST", "/api/routes", { map_id: working, name: tour.name, stops: tour.stops, old_name: tour.old }))) setTour(null);
  };

  const via = active?.leg?.via ?? [];
  return (
    <>
      <PageHeader title="Navigation" />
      <div className="grid grid-cols-12 gap-4 md:gap-6">
        <div className="col-span-12 space-y-4 md:space-y-6 xl:col-span-4">
          <Card className="p-5 sm:p-6">
            <CardHeader
              title="Robot position"
              subtitle="Start point for the console's route planning"
              right={pose ? <Badge tone={pose.source.startsWith("robot") ? "success" : "primary"} dot>{pose.source.startsWith("robot") ? "Live" : "Estimated"}</Badge> : <Badge tone="warning">Unknown</Badge>}
            />
            {pose ? (
              <div className="grid grid-cols-3 gap-3">
                {[
                  ["x", `${pose.x.toFixed(2)} m`],
                  ["y", `${pose.y.toFixed(2)} m`],
                  ["Heading", `${deg(pose.yaw)}°`],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-xl bg-gray-50 p-3 dark:bg-white/[0.03]">
                    <p className="text-theme-xs text-gray-500 dark:text-gray-400">{k}</p>
                    <p className="mt-1 text-sm font-semibold text-gray-800 dark:text-white/90">{v}</p>
                  </div>
                ))}
                <p className="col-span-3 text-theme-xs text-gray-500 dark:text-gray-400">
                  {pose.source} · {fmtSecs(state.now - pose.at)} ago
                </p>
              </div>
            ) : (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Show the console where the robot stands, so it can plan routes. Arrivals update it automatically.
                {state.pose_note && <span className="mt-1 block text-theme-xs">Last cleared: {state.pose_note}.</span>}
              </p>
            )}
            <div className="mt-5 flex flex-wrap gap-3">
              <Button size="sm" variant={mode === "pose" ? "primary" : "outline"} onClick={() => setMode(mode === "pose" ? "view" : "pose")} disabled={!working}>
                <Crosshair className="h-4 w-4" /> {mode === "pose" ? "Drag on the map…" : "Set on map"}
              </Button>
              {pose && !pose.source.startsWith("robot") && (
                <Button size="sm" variant="ghost" onClick={() => call(() => send("DELETE", "/api/pose"))}>
                  Clear
                </Button>
              )}
            </div>
          </Card>

          {job && (
            <Card className="p-5 sm:p-6">
              <CardHeader
                title={job.kind === "tour" ? `Tour · ${job.name}` : `Trip · ${job.name}`}
                subtitle={job.mode === "console" ? "Route planned by the console" : "Route planned by the robot"}
                right={<Badge tone={JOB_TONE[job.state] ?? "light"} dot>{job.state}</Badge>}
              />
              <ol className="space-y-2">
                {job.stops.map((s, i) => {
                  const done = i < job.stop_i || job.state === "done";
                  const cur = i === job.stop_i && !job.ended;
                  return (
                    <li key={i} className="flex items-center gap-3">
                      <span className={cx("flex h-7 w-7 items-center justify-center rounded-full text-theme-xs font-semibold", done ? "bg-success-500 text-white" : cur ? "bg-brand-500 text-white" : "bg-gray-100 text-gray-500 dark:bg-gray-800")}>{i + 1}</span>
                      <span className={cx("flex-1 text-sm", cur ? "font-semibold text-gray-800 dark:text-white/90" : "text-gray-600 dark:text-gray-400")}>{s.name}</span>
                      {cur && via.length > 0 && <span className="text-theme-xs text-gray-500 dark:text-gray-400">via {Math.min(job.via_i + 1, via.length)} / {via.length}</span>}
                      {cur && job.state === "dwell" && <Badge tone="info">waiting {s.dwell} s</Badge>}
                    </li>
                  );
                })}
              </ol>
              <p className="mt-4 text-theme-xs text-gray-500 dark:text-gray-400">
                {fmtSecs(job.elapsed)} {job.leg?.length ? `· leg ${job.leg.length.toFixed(1)} m` : ""} {job.leg?.note ? `· ${job.leg.note}` : ""}
              </p>
              {job.message && <p className={cx("mt-2 text-sm", job.state === "failed" ? "text-error-600 dark:text-error-500" : "text-gray-600 dark:text-gray-400")}>{job.message}</p>}
              {active && (
                <div className="mt-5 flex flex-wrap gap-3">
                  {active.state !== "paused" ? (
                    <Button variant="outline" size="sm" onClick={() => run("nav-pause")}>
                      <Pause className="h-4 w-4" /> Pause
                    </Button>
                  ) : (
                    <Button variant="outline" size="sm" onClick={() => run("nav-resume")}>
                      <Play className="h-4 w-4" /> Resume
                    </Button>
                  )}
                  <Button variant="danger" size="sm" onClick={() => run("nav-cancel")}>
                    <Square className="h-4 w-4" /> Stop
                  </Button>
                </div>
              )}
            </Card>
          )}

          <Card className="p-5 sm:p-6">
            <CardHeader
              title="Tours"
              subtitle="Visit waypoints in order"
              right={
                <Button size="sm" variant="outline" disabled={!working || rooms.length === 0} onClick={() => setTour({ old: null, name: "", stops: rooms.slice(0, 2).map((r) => ({ waypoint: r.name, dwell: 10 })) })}>
                  <Plus className="h-4 w-4" /> New tour
                </Button>
              }
            />
            {routes.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">{rooms.length ? "No tours yet." : "Add waypoints first."}</p>
            ) : (
              <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                {routes.map((r) => (
                  <li key={r.name} className="flex items-center gap-3 py-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-brand-400">
                      <RouteIcon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-gray-800 dark:text-white/90">{r.name}</p>
                      <p className="truncate text-theme-xs text-gray-500 dark:text-gray-400">{r.stops.map((s) => s.waypoint).join(" → ")}</p>
                    </div>
                    <Button size="sm" onClick={() => startTour(r)} disabled={!state.ready}>
                      <Play className="h-4 w-4" />
                    </Button>
                    <IconButton title="Edit tour" onClick={() => setTour({ old: r.name, name: r.name, stops: r.stops.map((s) => ({ ...s })) })}>
                      <Pencil className="h-4 w-4" />
                    </IconButton>
                    <IconButton
                      title="Delete tour"
                      onClick={async () => {
                        if (await confirm({ title: `Delete tour "${r.name}"?`, lines: ["Only removes it from this PC."], ok: "Delete", danger: true }))
                          await call(() => send("DELETE", `/api/routes?map_id=${working}&name=${encodeURIComponent(r.name)}`));
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </IconButton>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="col-span-12 xl:col-span-8">
          <Card className="p-5 sm:p-6">
            <CardHeader
              title="Map"
              subtitle={working ? `${state.working.name} · ${rooms.length} waypoints${mode === "waypoint" ? " · adding a waypoint" : mode === "pose" ? " · setting the robot position" : ""}` : "Set a working map in Mapping first"}
              right={
                <div className="w-full sm:w-[380px]">
                  <Segmented
                    value={mode}
                    onChange={(m) => {
                      setMode(m);
                      setInput(null);
                    }}
                    options={[
                      { value: "view", label: "View" },
                      { value: "waypoint", label: "Add waypoint", disabled: !working },
                      { value: "pose", label: "Robot position", disabled: !working },
                    ]}
                  />
                </div>
              }
            />
            <MapView
              source={working}
              rooms={rooms}
              target={active?.stops[active.stop_i]?.name}
              picking={mode !== "view"}
              onPose={setInput}
              pending={input ? { u: input.u, v: input.v, yaw: input.yaw } : null}
              preview={preview}
              maxH="68vh"
              empty={
                <Empty icon={<MapPin className="h-6 w-6" />} title="No working map">
                  Build a map and set it as the working map in Mapping.
                </Empty>
              }
            />
            <Legend items={[LEGEND.robot, LEGEND.estimate, LEGEND.room, LEGEND.route, LEGEND.target]} />
            {preview && (
              <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-blue-light-50 px-4 py-3 text-sm dark:bg-blue-light-500/15">
                <RouteIcon className="h-4 w-4 text-blue-light-500" />
                <span className="flex-1 text-gray-700 dark:text-gray-300">
                  Route to <b>{preview.to.name}</b>: {preview.length?.toFixed(1)} m · {preview.via.length - 1} via-point{preview.via.length === 2 ? "" : "s"} · starting from {startLabel(preview.start.source)}
                  {preview.snapped_goal && " · goal moved off the wall"}
                </span>
                <button type="button" aria-label="Clear preview" onClick={() => setPreview(null)} className="text-gray-500 hover:text-gray-800 dark:hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}
          </Card>
        </div>

        <div className="col-span-12">
          <Card className="overflow-hidden px-4 pb-3 pt-4 sm:px-6">
            <CardHeader
              title="Waypoints"
              subtitle="Position and the heading the robot turns to on arrival · saved on this PC per map"
              right={
                <Button size="sm" variant="outline" disabled={!working} onClick={() => setMode("waypoint")}>
                  <Plus className="h-4 w-4" /> Add on map
                </Button>
              }
            />
            {rooms.length === 0 ? (
              <p className="py-8 text-center text-sm text-gray-500 dark:text-gray-400">{working ? "No waypoints yet. Choose “Add waypoint” and drag on the map." : "Set a working map first."}</p>
            ) : (
              <div className="max-w-full overflow-x-auto">
                <table className="min-w-full">
                  <thead className="border-y border-gray-100 dark:border-gray-800">
                    <tr>
                      {["Waypoint", "Position", "Heading", ""].map((h) => (
                        <th key={h} className="py-3 pr-4 text-left text-theme-xs font-medium text-gray-500 dark:text-gray-400">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                    {rooms.map((room) => (
                      <tr key={room.name} className={cx(preview?.to.name === room.name && "bg-blue-light-50/60 dark:bg-blue-light-500/10")}>
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-3">
                            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#EE46BC]/10 text-[#EE46BC]">
                              <MapPin className="h-4 w-4" />
                            </span>
                            <span className="text-theme-sm font-medium text-gray-800 dark:text-white/90">{room.name}</span>
                          </div>
                        </td>
                        <td className="py-3 pr-4 text-theme-sm whitespace-nowrap text-gray-500 dark:text-gray-400">
                          {room.x.toFixed(2)}, {room.y.toFixed(2)} m
                        </td>
                        <td className="py-3 pr-4">
                          <span className="flex items-center gap-2 text-theme-sm text-gray-600 dark:text-gray-300">
                            <HeadingArrow yaw={room.yaw ?? 0} /> {deg(room.yaw ?? 0)}°
                          </span>
                        </td>
                        <td className="py-3">
                          <div className="flex justify-end gap-2">
                            <IconButton title="Preview the route" onClick={() => showRoute(room)}>
                              <RouteIcon className="h-4 w-4" />
                            </IconButton>
                            <Button size="sm" onClick={() => guide(room)} disabled={!state.ready}>
                              <Footprints className="h-4 w-4" /> Go
                            </Button>
                            <IconButton title="Edit position and heading" onClick={() => setEdit(room)}>
                              <Pencil className="h-4 w-4" />
                            </IconButton>
                            <IconButton title="Delete waypoint" onClick={() => del(room)}>
                              <Trash2 className="h-4 w-4" />
                            </IconButton>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* new waypoint from the map */}
      <PoseModal
        open={!!input && mode === "waypoint"}
        title="New waypoint"
        subtitle={`On ${state.working.name}. Fine-tune the heading if needed.`}
        initial={{ name: "", x: Number((input?.x ?? 0).toFixed(2)), y: Number((input?.y ?? 0).toFixed(2)), yawDeg: input?.yaw != null ? deg(input.yaw) : 0 }}
        onClose={() => setInput(null)}
        actions={(v) => (
          <>
            <Button variant="outline" onClick={() => setInput(null)}>
              Cancel
            </Button>
            <Button
              disabled={!v.name.trim()}
              onClick={async () => {
                if (await call(() => send("POST", "/api/rooms", { map_id: working, name: v.name, x: v.x, y: v.y, yaw_deg: v.yawDeg }))) setInput(null);
              }}
            >
              <MapPin className="h-4 w-4" /> Save waypoint
            </Button>
          </>
        )}
      />

      {/* robot position from the map */}
      <PoseModal
        open={!!input && mode === "pose"}
        title="Robot position"
        subtitle="Where the robot stands now and which way it faces."
        withName={false}
        initial={{ name: "", x: Number((input?.x ?? 0).toFixed(2)), y: Number((input?.y ?? 0).toFixed(2)), yawDeg: input?.yaw != null ? deg(input.yaw) : 0 }}
        onClose={() => setInput(null)}
        actions={(v) => (
          <>
            <Button variant="outline" onClick={() => setInput(null)}>
              Cancel
            </Button>
            <Button
              variant="outline"
              onClick={async () => {
                if (await call(() => send("POST", "/api/pose", { x: v.x, y: v.y, yaw_deg: v.yawDeg }))) {
                  setInput(null);
                  setMode("view");
                }
              }}
            >
              Use for planning only
            </Button>
            <Button onClick={() => relocalizeHere(v.x, v.y, v.yawDeg).then(() => setMode("view"))}>
              <Crosshair className="h-4 w-4" /> Relocalize here
            </Button>
          </>
        )}
      />

      {/* edit a waypoint */}
      <PoseModal
        open={!!edit}
        title={`Edit ${edit?.name ?? ""}`}
        subtitle="Position in map metres and the heading on arrival."
        initial={{ name: edit?.name ?? "", x: edit?.x ?? 0, y: edit?.y ?? 0, yawDeg: deg(edit?.yaw ?? 0) }}
        onClose={() => setEdit(null)}
        actions={(v) => (
          <>
            <Button variant="outline" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button
              disabled={!v.name.trim()}
              onClick={async () => {
                if (edit && (await call(() => send("POST", "/api/rooms/update", { map_id: working, old_name: edit.name, name: v.name, x: v.x, y: v.y, yaw_deg: v.yawDeg })))) setEdit(null);
              }}
            >
              Save changes
            </Button>
          </>
        )}
      />

      {/* tour builder */}
      <Modal open={!!tour} onClose={() => setTour(null)} className="max-w-[640px]">
        {tour && (
          <form onSubmit={(e) => e.preventDefault()}>
            <h4 className="mb-1 pr-10 text-xl font-semibold text-gray-800 dark:text-white/90">{tour.old ? `Edit tour` : "New tour"}</h4>
            <p className="mb-6 text-sm text-gray-500 dark:text-gray-400">The robot visits the stops in order and waits at each one before moving on.</p>
            <Label htmlFor="tour-name">Tour name</Label>
            <Input id="tour-name" autoFocus value={tour.name} maxLength={40} placeholder="e.g. Office tour" onChange={(e) => setTour({ ...tour, name: e.target.value })} />
            <div className="mt-5 space-y-2">
              {tour.stops.map((s, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-theme-xs font-semibold text-brand-500 dark:bg-brand-500/15">{i + 1}</span>
                  <select
                    value={s.waypoint}
                    onChange={(e) => setTour({ ...tour, stops: tour.stops.map((x, k) => (k === i ? { ...x, waypoint: e.target.value } : x)) })}
                    className="h-10 min-w-0 flex-1 rounded-lg border border-gray-300 bg-transparent px-3 text-sm text-gray-800 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
                  >
                    {rooms.map((r) => (
                      <option key={r.name} value={r.name}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                  <Input
                    type="number"
                    min={0}
                    max={600}
                    value={s.dwell}
                    title="Wait at this stop (seconds)"
                    onChange={(e) => setTour({ ...tour, stops: tour.stops.map((x, k) => (k === i ? { ...x, dwell: Number(e.target.value) } : x)) })}
                    className="h-10 w-20"
                  />
                  <span className="text-theme-xs text-gray-500">s</span>
                  <IconButton title="Move up" disabled={i === 0} onClick={() => setTour({ ...tour, stops: tour.stops.map((x, k) => (k === i - 1 ? tour.stops[i] : k === i ? tour.stops[i - 1] : x)) })}>
                    <ArrowUp className="h-4 w-4" />
                  </IconButton>
                  <IconButton title="Move down" disabled={i === tour.stops.length - 1} onClick={() => setTour({ ...tour, stops: tour.stops.map((x, k) => (k === i + 1 ? tour.stops[i] : k === i ? tour.stops[i + 1] : x)) })}>
                    <ArrowDown className="h-4 w-4" />
                  </IconButton>
                  <IconButton title="Remove stop" onClick={() => setTour({ ...tour, stops: tour.stops.filter((_, k) => k !== i) })}>
                    <X className="h-4 w-4" />
                  </IconButton>
                </div>
              ))}
            </div>
            <Button className="mt-3" variant="ghost" size="sm" disabled={!rooms.length} onClick={() => setTour({ ...tour, stops: [...tour.stops, { waypoint: rooms[0].name, dwell: 10 }] })}>
              <Plus className="h-4 w-4" /> Add stop
            </Button>
            <p className="mt-2 text-theme-xs text-gray-500 dark:text-gray-400">The wait at the last stop is ignored - the tour ends there.</p>
            <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => setTour(null)}>
                Cancel
              </Button>
              <Button disabled={!tour.name.trim() || tour.stops.length === 0} onClick={saveTour}>
                Save tour
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
