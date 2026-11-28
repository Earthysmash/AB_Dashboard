import { Save } from "lucide-react";
import { useEffect, useState } from "react";
import { getJSON, send, type Settings as S } from "../api";
import { Alert, Button, Card, CardHeader, Input, Label, PageHeader, Segmented, Toggle } from "../components/ui";
import { errorToast, useApp } from "../context";

const FIELDS: { key: keyof S; label: string; hint: string; num?: boolean }[] = [
  { key: "api_host", label: "Robot API host (SOC1)", hint: "Maps, localization and navigation" },
  { key: "map_port", label: "Map / localization API port", hint: "AimDK HTTP JSON-RPC", num: true },
  { key: "pnc_port", label: "Navigation API port", hint: "PncService", num: true },
  { key: "loc_state", label: "Localization state (IP:PORT)", hint: "SLAMLocalizationService on SOC0" },
  { key: "mqtt", label: "Robot MQTT (IP:PORT)", hint: "Live state - subscribe only" },
  { key: "bridge_url", label: "Foxglove bridge URL", hint: "Empty = off. Cameras and LiDAR only" },
];

export function Settings() {
  const { notify, refresh } = useApp();
  const [s, setS] = useState<S | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    getJSON<S>("/api/settings").then(setS).catch((e) => notify("error", errorToast(e, "Couldn't load the settings")));
  }, [notify]);
  if (!s) return <PageHeader title="Settings" />;

  const save = async () => {
    setBusy(true);
    try {
      const r = await send("POST", "/api/settings", s);
      notify("success", `${r.message}. Restart the console after changing robot addresses.`);
      refresh();
    } catch (e) {
      notify("error", errorToast(e, "Couldn't save the settings"));
    }
    setBusy(false);
  };

  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid grid-cols-12 gap-4 md:gap-6">
        <div className="col-span-12 space-y-4 md:space-y-6 xl:col-span-5">
          <Card className="p-5 sm:p-6">
            <CardHeader title="Safety" subtitle="Applies immediately after saving" />
            <Toggle on={s.read_only} onChange={(v) => setS({ ...s, read_only: v })} label="Read-only mode - block every command that changes the robot" />
            <Alert variant="info" title="Navigation speed is set by the robot" className="mt-6">
              Its path-following controller (MPPI) caps forward speed at 0.5 m/s, overall limit 0.8 m/s (robot config, firmware v1.0.0.31). The HTTP navigation command has no speed field, so this console cannot lower it.
            </Alert>
            <Alert variant="warning" title="The STOP button is not an emergency stop" className="mt-4">
              Keep the robot's own emergency stop within reach while it guides visitors.
            </Alert>
          </Card>
          <Card className="p-5 sm:p-6">
            <CardHeader title="Route planning" subtitle="How Go and tours choose the route" />
            <Segmented
              value={s.planner}
              onChange={(v) => setS({ ...s, planner: v })}
              options={[
                { value: "console", label: "Console plans (A*)" },
                { value: "robot", label: "Robot plans" },
              ]}
            />
            <p className="mt-3 text-theme-xs text-gray-500 dark:text-gray-400">
              {s.planner === "console"
                ? "The console plans on the saved map from the robot's position and sends via-points one by one; the robot still avoids obstacles locally. If the robot position is unknown, the goal goes straight to the robot."
                : "The goal is sent straight to the robot; its own planner picks the route."}
            </p>
            <div className="mt-5 grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="inflate">Wall clearance (m)</Label>
                <Input id="inflate" type="number" step={0.05} min={0.3} max={1.5} value={s.plan_inflate_m} onChange={(e) => setS({ ...s, plan_inflate_m: Number(e.target.value) })} />
              </div>
              <div>
                <Label htmlFor="viamax">Longest leg (m)</Label>
                <Input id="viamax" type="number" step={1} min={2} max={30} value={s.plan_via_max_m} onChange={(e) => setS({ ...s, plan_via_max_m: Number(e.target.value) })} />
              </div>
            </div>
            <p className="mt-2 text-theme-xs text-gray-500 dark:text-gray-400">The robot pauses briefly at each via-point. Save with “Save settings”.</p>
          </Card>
          <Card className="p-5 sm:p-6">
            <CardHeader title="About" />
            <dl className="space-y-3 text-theme-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-gray-500 dark:text-gray-400">Console</dt>
                <dd className="font-medium text-gray-800 dark:text-white/90">v{s.version}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-gray-500 dark:text-gray-400">Data folder</dt>
                <dd className="truncate font-medium text-gray-800 dark:text-white/90" title={s.data_dir}>
                  {s.data_dir}
                </dd>
              </div>
            </dl>
          </Card>
        </div>

        <div className="col-span-12 xl:col-span-7">
          <Card className="p-5 sm:p-6">
            <CardHeader title="Robot connection" subtitle="Restart the console after changing these" />
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              {FIELDS.map((f) => (
                <div key={f.key} className={f.key === "bridge_url" ? "sm:col-span-2" : ""}>
                  <Label htmlFor={f.key}>{f.label}</Label>
                  <Input
                    id={f.key}
                    type={f.num ? "number" : "text"}
                    value={String(s[f.key] ?? "")}
                    onChange={(e) => setS({ ...s, [f.key]: f.num ? Number(e.target.value) : e.target.value })}
                  />
                  <p className="mt-1.5 text-theme-xs text-gray-500 dark:text-gray-400">{f.hint}</p>
                </div>
              ))}
            </div>
            <div className="mt-8 flex justify-end">
              <Button onClick={save} disabled={busy}>
                <Save className="h-4 w-4" /> Save settings
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
