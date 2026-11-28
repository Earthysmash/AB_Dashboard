import { Footprints, MapPin, Pause, Play, Square, Trash2 } from "lucide-react";
import { useState } from "react";
import { deg, send, type Room } from "../api";
import { useGuide, useRooms } from "../actions";
import { LEGEND, Legend, MapView, type PoseInput } from "../components/MapView";
import { PoseModal } from "../components/PoseForm";
import { Badge, Button, Card, CardHeader, Checklist, Empty, IconButton, PageHeader, Toggle } from "../components/ui";
import { errorToast, useApp } from "../context";
import { cx, fmtSecs, pretty } from "../util";

export function Reception() {
  const { state, confirm, run, notify } = useApp();
  const [adding, setAdding] = useState(false);
  const [input, setInput] = useState<PoseInput | null>(null);
  const [bump, setBump] = useState(0);
  const working = state?.working.id ?? null;
  const rooms = useRooms(working, bump);
  const guide = useGuide();
  if (!state) return <PageHeader title="Reception" />;

  const trip = state.trip;
  const job = state.job && !state.job.ended ? state.job : null;
  const active = trip && !trip.ended ? trip : null;
  const goal = job ? job.stops[job.stop_i]?.name : active?.room;

  const del = async (room: Room) => {
    if (!(await confirm({ title: `Delete room "${room.name}"?`, lines: ["Only removes it from this PC."], ok: "Delete", danger: true }))) return;
    try {
      await send("DELETE", `/api/rooms?map_id=${working}&name=${encodeURIComponent(room.name)}`);
      setBump((b) => b + 1);
    } catch (e) {
      notify("error", errorToast(e, "Couldn't delete the room"));
    }
  };

  return (
    <>
      <PageHeader title="Reception" />
      <div className="grid grid-cols-12 gap-4 md:gap-6">
        <div className="col-span-12 space-y-4 md:space-y-6 xl:col-span-4">
          {(job || trip) && (
            <Card className="p-5 sm:p-6">
              <CardHeader
                title={job?.kind === "tour" ? `Tour · ${job.name}` : "Current trip"}
                subtitle={job ? (job.leg?.via.length ? `Via-point ${Math.min(job.via_i + 1, job.leg.via.length)} of ${job.leg.via.length}` : "Planning the route…") : `Task ${trip?.task_id}`}
                right={<Badge tone={job ? (job.state === "paused" ? "warning" : "primary") : trip?.state === "SUCCESS" ? "success" : "light"} dot>{job ? job.state : pretty(trip?.state)}</Badge>}
              />
              <div className="flex items-center gap-4">
                <span className={cx("flex h-12 w-12 items-center justify-center rounded-xl", job || active ? "bg-brand-50 text-brand-500 dark:bg-brand-500/15" : "bg-gray-100 text-gray-500 dark:bg-gray-800")}>
                  <Footprints className="h-6 w-6" />
                </span>
                <div>
                  <p className="text-lg font-semibold text-gray-800 dark:text-white/90">{goal ?? trip?.room}</p>
                  <p className="text-theme-sm text-gray-500 dark:text-gray-400">
                    {fmtSecs(job ? job.elapsed : trip?.elapsed ?? 0)} {job || active ? "elapsed" : "total"}
                  </p>
                </div>
              </div>
              {state.job?.ended && state.job.message && <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">{state.job.message}</p>}
              {(job || active) && (
                <div className="mt-5 flex flex-wrap gap-3">
                  {(job ? job.state !== "paused" : active?.state === "RUNNING") && (
                    <Button variant="outline" size="sm" onClick={() => run("nav-pause")}>
                      <Pause className="h-4 w-4" /> Pause
                    </Button>
                  )}
                  {(job ? job.state === "paused" : active?.state === "PAUSED") && (
                    <Button variant="outline" size="sm" onClick={() => run("nav-resume")}>
                      <Play className="h-4 w-4" /> Resume
                    </Button>
                  )}
                  <Button variant="danger" size="sm" onClick={() => run("nav-cancel")}>
                    <Square className="h-4 w-4" /> Cancel
                  </Button>
                </div>
              )}
            </Card>
          )}
          <Card className="p-5 sm:p-6">
            <CardHeader title="Readiness" subtitle="All must pass before Go" right={<Badge tone={state.ready ? "success" : "warning"}>{state.ready ? "Ready" : "Not ready"}</Badge>} />
            <Checklist items={state.readiness} />
          </Card>
        </div>

        <div className="col-span-12 xl:col-span-8">
          <Card className="p-5 sm:p-6">
            <CardHeader
              title="Working map"
              subtitle={working ? (adding ? "Press where the room is, drag towards the direction the robot should face, release" : state.working.name) : "Set a working map in Mapping first"}
              right={<Toggle on={adding} onChange={setAdding} disabled={!working} label="Add room on the map" />}
            />
            <MapView
              source={working}
              rooms={rooms}
              target={goal}
              picking={adding}
              onPose={setInput}
              pending={input ? { u: input.u, v: input.v, yaw: input.yaw } : null}
              empty={
                <Empty icon={<MapPin className="h-6 w-6" />} title="No working map">
                  Build a map and set it as the working map in Mapping.
                </Empty>
              }
            />
            <Legend items={[LEGEND.robot, LEGEND.estimate, LEGEND.room, LEGEND.route, LEGEND.target]} />
          </Card>
        </div>

        <div className="col-span-12">
          <Card className="overflow-hidden px-4 pb-3 pt-4 sm:px-6">
            <CardHeader
              title="Rooms"
              subtitle="Waypoints visitors can be guided to · saved on this PC per map · edit headings and tours in Navigation"
              right={<Badge tone="primary">{rooms.length} room{rooms.length === 1 ? "" : "s"}</Badge>}
            />
            {!working ? (
              <p className="py-8 text-center text-sm text-gray-500 dark:text-gray-400">Set a working map first (Mapping).</p>
            ) : rooms.length === 0 ? (
              <p className="py-8 text-center text-sm text-gray-500 dark:text-gray-400">No rooms yet. Turn on “Add room on the map” and drag on the map.</p>
            ) : (
              <div className="max-w-full overflow-x-auto">
                <table className="min-w-full">
                  <thead className="border-y border-gray-100 dark:border-gray-800">
                    <tr>
                      {["Room", "Position", "Facing", ""].map((h) => (
                        <th key={h} className="py-3 pr-4 text-left text-theme-xs font-medium text-gray-500 dark:text-gray-400">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                    {rooms.map((room) => {
                      const isTarget = goal === room.name;
                      return (
                        <tr key={room.name}>
                          <td className="py-3 pr-4">
                            <div className="flex items-center gap-3">
                              <span className={cx("flex h-10 w-10 items-center justify-center rounded-full", isTarget ? "bg-warning-50 text-warning-500 dark:bg-warning-500/15" : "bg-[#EE46BC]/10 text-[#EE46BC]")}>
                                <MapPin className="h-5 w-5" />
                              </span>
                              <span className="text-theme-sm font-medium text-gray-800 dark:text-white/90">{room.name}</span>
                              {isTarget && <Badge tone="warning">Going now</Badge>}
                            </div>
                          </td>
                          <td className="py-3 pr-4 text-theme-sm whitespace-nowrap text-gray-500 dark:text-gray-400">
                            {room.x.toFixed(2)}, {room.y.toFixed(2)} m
                          </td>
                          <td className="py-3 pr-4 text-theme-sm text-gray-500 dark:text-gray-400">{deg(room.yaw ?? 0)}°</td>
                          <td className="py-3">
                            <div className="flex justify-end gap-2">
                              <Button size="sm" onClick={() => guide(room)} disabled={!state.ready} title={state.ready ? "Guide a visitor here" : "Not ready - see Readiness"}>
                                <Footprints className="h-4 w-4" /> Go
                              </Button>
                              <IconButton title="Delete room" onClick={() => del(room)}>
                                <Trash2 className="h-4 w-4" />
                              </IconButton>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      </div>

      <PoseModal
        open={!!input}
        title="New room"
        subtitle={`On ${state.working.name}. The arrow is the direction the robot faces when it arrives.`}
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
                try {
                  const r = await send("POST", "/api/rooms", { map_id: working, name: v.name, x: v.x, y: v.y, yaw_deg: v.yawDeg });
                  notify("success", r.message);
                  setInput(null);
                  setBump((b) => b + 1);
                } catch (e) {
                  notify("warning", errorToast(e, "Couldn't save the room"));
                }
              }}
            >
              <MapPin className="h-4 w-4" /> Save room
            </Button>
          </>
        )}
      />
    </>
  );
}
