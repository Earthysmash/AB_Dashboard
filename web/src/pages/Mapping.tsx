import { Check, Eye, LocateFixed, Map as MapIcon, Play, Save, Square, Star, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { LEGEND, Legend, MapView } from "../components/MapView";
import { Badge, Button, Card, CardHeader, Empty, IconButton, Input, Label, PageHeader } from "../components/ui";
import { useApp } from "../context";
import { cx, fmtSecs, pretty } from "../util";
import { useRooms } from "../actions";

type Step = "prepare" | "walk" | "save" | "use" | "reloc" | "done";
const STEPS: { id: Step; title: string; hint: string }[] = [
  { id: "prepare", title: "Prepare", hint: "Robot standing" },
  { id: "walk", title: "Walk", hint: "Build the map" },
  { id: "save", title: "Save", hint: "Name the map" },
  { id: "use", title: "Use", hint: "Working map" },
  { id: "reloc", title: "Relocalize", hint: "Find itself" },
  { id: "done", title: "Done", hint: "Ready" },
];

function stamp() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `reception_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

function useSessionState<T>(key: string, initial: T) {
  const [v, setV] = useState<T>(() => {
    try {
      const s = sessionStorage.getItem(key);
      return s ? (JSON.parse(s) as T) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(key, JSON.stringify(v));
    } catch {
      /* not remembered */
    }
  }, [key, v]);
  return [v, setV] as const;
}

export function Mapping() {
  const { state, confirm, run, notify } = useApp();
  const [step, setStep] = useSessionState<Step>("x2-map-step", "prepare");
  const [savedId, setSavedId] = useSessionState<string | null>("x2-map-saved", null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [name, setName] = useState(stamp);
  const [busy, setBusy] = useState(false);

  const mapping = state?.main_state === "MAPPING";
  const reloc = state?.reloc ?? null;
  useEffect(() => {
    if (mapping && (step === "prepare" || step === "done")) setStep("walk");
  }, [mapping, step, setStep]);
  useEffect(() => {
    if (reloc?.result === "success" && step === "reloc") setStep("done");
  }, [reloc?.result, step, setStep]);

  const working = state?.working.id ?? null;
  const source = state?.realtime ? "live" : viewing ?? savedId ?? working;
  const rooms = useRooms(source !== "live" ? source : null);
  if (!state) return <PageHeader title="Mapping" />;
  const nameOf = (id: string | null) => state.maps.find((m) => m.id === id)?.name ?? id ?? "";

  const startMapping = async () => {
    if (!(await confirm({ title: "Start mapping?", lines: ["The robot's SLAM starts building a new map.", "Keep an operator and the emergency stop ready."], ok: "Start mapping" }))) return;
    if (await run("start-mapping")) setStep("walk");
  };
  const discard = async () => {
    if (!(await confirm({ title: "Discard this mapping run?", lines: ["Mapping stops and nothing is saved."], ok: "Discard", danger: true }))) return;
    if (await run("discard-mapping")) setStep("prepare");
  };
  const save = async () => {
    const n = name.trim();
    if (!n || n.length > 40)
      return notify("warning", { title: "Can't save with that name", reason: "A map name needs 1 to 40 characters.", hint: "Type a short name, e.g. lobby_floor1." });
    if (!(await confirm({ title: `Save the map as "${n}"?`, lines: ["Mapping stops and the map is saved on the robot.", "Saving can take up to 2 minutes."], ok: "Save map" }))) return;
    setBusy(true);
    const r = await run("save-mapping", { name: n });
    setBusy(false);
    if (r) {
      const mid = (r.map_id as string | null) ?? null;
      setSavedId(mid);
      setViewing(mid);
      setStep("use");
    }
  };
  const setWorking = async (mid: string) => {
    if (!(await confirm({ title: `Use "${nameOf(mid)}" as the working map?`, lines: ["The robot will localize and navigate on this map.", "It must relocalize afterwards."], ok: "Set as working map" }))) return false;
    const r = await run("set-working", { map_id: mid });
    return !!r && r.verified !== false;
  };
  const relocalize = async (mid = working) => {
    if (!mid)
      return notify("warning", { title: "Can't relocalize yet", reason: "The robot has no working map to search on.", hint: "Set one first: Map library → ★." });
    if (!(await confirm({ title: `Relocalize on "${nameOf(mid)}"?`, lines: ["The robot searches for its position on the working map.", "Keep it standing still inside the mapped area, ideally near where mapping started."], ok: "Relocalize" }))) return;
    if (await run("relocalize", { map_id: mid })) setStep("reloc");
  };
  const stopReloc = async () => {
    if (await confirm({ title: "Stop relocalization?", ok: "Stop" })) await run("stop-reloc");
  };

  const idx = STEPS.findIndex((s) => s.id === step);
  const rt = state.realtime;
  const relocRunning = !!reloc && !reloc.ended;

  return (
    <>
      <PageHeader title="Mapping" />

      <Card className="mb-6 p-5 sm:p-6">
        <ol className="flex items-center overflow-x-auto no-scrollbar">
          {STEPS.map((s, i) => {
            const done = i < idx;
            const active = i === idx;
            return (
              <li key={s.id} className={cx("flex items-center", i < STEPS.length - 1 && "flex-1")}>
                <button type="button" onClick={() => setStep(s.id)} className="flex shrink-0 items-center gap-3 text-left">
                  <span
                    className={cx(
                      "flex h-10 w-10 items-center justify-center rounded-full text-sm font-semibold transition",
                      done && "bg-success-500 text-white",
                      active && "bg-brand-500 text-white ring-4 ring-brand-500/15",
                      !done && !active && "bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400",
                    )}
                  >
                    {done ? <Check className="h-5 w-5" /> : i + 1}
                  </span>
                  <span className="hidden md:block">
                    <span className={cx("block text-theme-sm font-semibold", active ? "text-gray-800 dark:text-white/90" : "text-gray-500 dark:text-gray-400")}>{s.title}</span>
                    <span className="block text-theme-xs text-gray-400">{s.hint}</span>
                  </span>
                </button>
                {i < STEPS.length - 1 && <span className={cx("mx-3 h-0.5 min-w-6 flex-1 rounded", i < idx ? "bg-success-500" : "bg-gray-200 dark:bg-gray-800")} />}
              </li>
            );
          })}
        </ol>
      </Card>

      <div className="grid grid-cols-12 gap-4 md:gap-6">
        <div className="col-span-12 space-y-4 md:space-y-6 xl:col-span-5">
          <Card className="p-5 sm:p-6">
            {step === "prepare" && (
              <>
                <CardHeader title="1 · Prepare" subtitle="Before the robot starts building a map" />
                <ul className="mb-6 space-y-3 text-sm text-gray-600 dark:text-gray-400">
                  <li>• Robot standing (<span className="font-medium text-gray-800 dark:text-white/90">STAND_DEFAULT</span>), operator with remote and emergency stop ready.</li>
                  <li>• Start where the robot usually stands, for example the reception desk.</li>
                  <li>• The LiDAR sees <span className="font-medium text-gray-800 dark:text-white/90">120° to the front</span> only: turn the robot so it sees every wall.</li>
                </ul>
                <div className="flex items-center justify-between gap-3">
                  <Badge tone={state.mode === "STAND_DEFAULT" ? "success" : "warning"} dot>Mode {pretty(state.mode)}</Badge>
                  <Button onClick={startMapping}>
                    <Play className="h-4 w-4" /> Start mapping
                  </Button>
                </div>
              </>
            )}
            {step === "walk" && (
              <>
                <CardHeader title="2 · Walk the area" subtitle="The live map grows as the robot sees more" right={mapping ? <Badge tone="error" dot>Mapping</Badge> : <Badge>{pretty(state.main_state)}</Badge>} />
                <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">Walk slowly through every room and corridor, then come back to the start.</p>
                <div className="mb-6 grid grid-cols-3 gap-3">
                  {[
                    ["Robot at", rt?.robot_m ? `${rt.robot_m[0].toFixed(1)}, ${rt.robot_m[1].toFixed(1)} m` : "—"],
                    ["Path", rt ? `${rt.path_len} pts` : "—"],
                    ["Map size", rt ? `${(rt.w / rt.res).toFixed(0)}×${(rt.h / rt.res).toFixed(0)} m` : "—"],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-xl bg-gray-50 p-3 dark:bg-white/[0.03]">
                      <p className="text-theme-xs text-gray-500 dark:text-gray-400">{k}</p>
                      <p className="mt-1 text-sm font-semibold text-gray-800 dark:text-white/90">{v}</p>
                    </div>
                  ))}
                </div>
                {!rt && <p className="mb-4 text-theme-xs text-gray-500 dark:text-gray-400">Waiting for the live map from the robot…</p>}
                <div className="flex flex-wrap justify-end gap-3">
                  <Button variant="outline" onClick={discard}>
                    <Trash2 className="h-4 w-4" /> Discard
                  </Button>
                  <Button onClick={() => setStep("save")}>
                    <Save className="h-4 w-4" /> Finish → save
                  </Button>
                </div>
              </>
            )}
            {step === "save" && (
              <>
                <CardHeader title="3 · Save the map" subtitle="Mapping stops and the map is stored on the robot" />
                <Label htmlFor="mapname">Map name</Label>
                <Input id="mapname" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
                <p className="mt-2 text-theme-xs text-gray-500 dark:text-gray-400">Saving can take up to 2 minutes.</p>
                <div className="mt-6 flex justify-end">
                  <Button onClick={save} disabled={busy}>
                    <Save className="h-4 w-4" /> {busy ? "Saving on the robot…" : "Save map"}
                  </Button>
                </div>
              </>
            )}
            {step === "use" && (
              <>
                <CardHeader title="4 · Use this map" subtitle="Localization and navigation use the working map" />
                <p className="mb-6 text-sm text-gray-600 dark:text-gray-400">
                  Make <span className="font-medium text-gray-800 dark:text-white/90">{nameOf(savedId ?? working) || "the new map"}</span> the robot's working map.
                </p>
                <div className="flex justify-end">
                  <Button
                    disabled={!(savedId ?? working)}
                    onClick={async () => {
                      const mid = savedId ?? working;
                      if (mid && (await setWorking(mid))) setStep("reloc");
                    }}
                  >
                    <Star className="h-4 w-4" /> Set as working map
                  </Button>
                </div>
              </>
            )}
            {step === "reloc" && (
              <>
                <CardHeader title="5 · Relocalize" subtitle="Needed after switching maps, after boot, or if the robot was moved" />
                <p className="mb-5 text-sm text-gray-600 dark:text-gray-400">Keep the robot standing still inside the mapped area.</p>
                {reloc && (
                  <div className="mb-6 rounded-xl bg-gray-50 p-4 dark:bg-white/[0.03]">
                    <div className="mb-2 flex items-center justify-between text-sm">
                      <span className="font-medium text-gray-800 dark:text-white/90">{reloc.name}</span>
                      <Badge tone={relocRunning ? "primary" : reloc.result === "success" ? "success" : "warning"}>
                        {relocRunning ? `Searching ${fmtSecs(reloc.elapsed)}` : reloc.result === "success" ? `Localized in ${fmtSecs(reloc.elapsed)}` : reloc.result === "timeout" ? "Not confirmed" : "Stopped"}
                      </Badge>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800">
                      <div
                        className={cx("h-full rounded-full transition-all", reloc.result === "success" ? "bg-success-500" : relocRunning ? "bg-brand-500" : "bg-warning-500")}
                        style={{ width: `${reloc.result === "success" ? 100 : Math.min(100, (100 * reloc.elapsed) / state.reloc_timeout)}%` }}
                      />
                    </div>
                    {reloc.result === "timeout" && <p className="mt-2 text-theme-xs text-gray-500 dark:text-gray-400">Check the robot stands still in the mapped area, then try again.</p>}
                  </div>
                )}
                <div className="flex justify-end gap-3">
                  {relocRunning && (
                    <Button variant="outline" onClick={stopReloc}>
                      <Square className="h-4 w-4" /> Stop
                    </Button>
                  )}
                  <Button onClick={() => relocalize()} disabled={!working || relocRunning}>
                    <LocateFixed className="h-4 w-4" /> Relocalize
                  </Button>
                </div>
              </>
            )}
            {step === "done" && (
              <>
                <CardHeader title="Done" subtitle="The robot is localized on the working map" right={<Badge tone="success">Ready</Badge>} />
                <p className="mb-6 text-sm text-gray-600 dark:text-gray-400">Add rooms and guide visitors in Reception.</p>
                <div className="flex justify-end gap-3">
                  <Button variant="outline" onClick={() => setStep("prepare")}>
                    Start over
                  </Button>
                  <a href="#/reception" className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-5 py-3 text-sm font-medium text-white shadow-theme-xs hover:bg-brand-600">
                    Go to Reception
                  </a>
                </div>
              </>
            )}
          </Card>

          <Card className="overflow-hidden px-4 pb-3 pt-4 sm:px-6">
            <CardHeader title="Map library" subtitle={`${state.maps.length} map${state.maps.length === 1 ? "" : "s"} stored on the robot`} />
            {state.maps.length === 0 ? (
              <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">No maps stored on the robot</p>
            ) : (
              <table className="min-w-full">
                <thead className="border-y border-gray-100 dark:border-gray-800">
                  <tr>
                    <th className="py-3 text-left text-theme-xs font-medium text-gray-500 dark:text-gray-400">Map</th>
                    <th className="py-3 text-left text-theme-xs font-medium text-gray-500 dark:text-gray-400">Status</th>
                    <th className="py-3 text-right text-theme-xs font-medium text-gray-500 dark:text-gray-400">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {state.maps.map((m) => {
                    const isWorking = m.id === working;
                    return (
                      <tr key={m.id} className={cx(source === m.id && "bg-brand-25 dark:bg-brand-500/[0.06]")}>
                        <td className="py-3 pr-3">
                          <p className="text-theme-sm font-medium text-gray-800 dark:text-white/90">{m.name}</p>
                          <p className="text-theme-xs text-gray-500 dark:text-gray-400">ID {m.id}</p>
                        </td>
                        <td className="py-3 pr-3">
                          {isWorking ? <Badge tone="primary">★ Working</Badge> : state.localized.id === m.id ? <Badge tone="success">Localized</Badge> : <Badge>Saved</Badge>}
                        </td>
                        <td className="py-3">
                          <div className="flex justify-end gap-2">
                            <IconButton title="Show on the map" onClick={() => setViewing(m.id)}>
                              <Eye className="h-4 w-4" />
                            </IconButton>
                            <IconButton title={isWorking ? "Already the working map" : "Set as working map"} disabled={isWorking} onClick={() => setWorking(m.id)}>
                              <Star className="h-4 w-4" />
                            </IconButton>
                            <IconButton
                              title={isWorking ? "Relocalize on this map" : "Set it as the working map first"}
                              disabled={!isWorking || relocRunning}
                              onClick={() => relocalize(m.id)}
                            >
                              <LocateFixed className="h-4 w-4" />
                            </IconButton>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>
        </div>

        <div className="col-span-12 xl:col-span-7">
          <Card className="p-5 sm:p-6">
            <CardHeader
              title="Map"
              subtitle={source === "live" ? "Live mapping" : source ? nameOf(source) : "Nothing to show yet"}
              right={source === "live" ? <Badge tone="error" dot>Live</Badge> : source === working && source ? <Badge tone="primary">★ Working map</Badge> : source ? <Badge>Saved map</Badge> : undefined}
            />
            <MapView
              source={source}
              rooms={rooms}
              maxH="70vh"
              empty={
                <Empty icon={<MapIcon className="h-6 w-6" />} title="No map yet">
                  Start mapping, or pick a map from the library.
                </Empty>
              }
              footer={(m) => (
                <p className="mt-3 text-theme-xs text-gray-500 dark:text-gray-400">
                  {m.w}×{m.h} px · {(m.w / m.res).toFixed(1)}×{(m.h / m.res).toFixed(1)} m · {m.res} px/m
                </p>
              )}
            />
            <Legend items={source === "live" ? [LEGEND.robot, LEGEND.path, LEGEND.points, LEGEND.origin] : [LEGEND.robot, LEGEND.room, LEGEND.origin]} />
          </Card>
        </div>
      </div>
    </>
  );
}
