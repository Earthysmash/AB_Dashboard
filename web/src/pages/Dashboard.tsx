import { ArrowRight, BatteryFull, BatteryLow, BatteryMedium, Footprints, LocateFixed, Map as MapIcon, Navigation } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useRooms } from "../actions";
import { deg, getJSON } from "../api";
import { AreaChart, RadialGauge } from "../components/charts";
import { LEGEND, Legend, MapView } from "../components/MapView";
import { Badge, Card, CardHeader, Checklist, Empty, PageHeader, Segmented, type Tone } from "../components/ui";
import { useApp } from "../context";
import { cx, fmtSecs, NAV_READY_MODES, parseLog, pretty } from "../util";

function Metric({ icon, label, value, badge, tone }: { icon: ReactNode; label: string; value: ReactNode; badge: ReactNode; tone: Tone }) {
  return (
    <Card className="p-5 md:p-6">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-white/90">{icon}</div>
      <div className="mt-5 flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 max-w-full">
          <span className="text-sm text-gray-500 dark:text-gray-400">{label}</span>
          <h4
            title={typeof value === "string" ? value : undefined}
            className={cx(
              "mt-2 truncate font-bold text-gray-800 dark:text-white/90",
              typeof value === "string" && value.length > 7 ? "text-2xl leading-[38px]" : "text-title-sm",
            )}
          >
            {value}
          </h4>
        </div>
        <Badge tone={tone}>{badge}</Badge>
      </div>
    </Card>
  );
}

export function Dashboard() {
  const { state } = useApp();
  const [view, setView] = useState<"working" | "live">("working");
  const [log, setLog] = useState<string[]>([]);
  const rooms = useRooms(state?.working.id);

  useEffect(() => {
    const load = () => getJSON<{ lines: string[] }>("/api/log").then((d) => setLog(d.lines)).catch(() => {});
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, []);

  const hasLive = !!state?.realtime;
  useEffect(() => {
    if (hasLive) setView("live");
  }, [hasLive]);

  if (!state) return <PageHeader title="Dashboard" />;

  const b = state.battery;
  const bTone: Tone = b === null ? "light" : b > 40 ? "success" : b > 20 ? "warning" : "error";
  const BIcon = b === null || b > 60 ? BatteryFull : b > 25 ? BatteryMedium : BatteryLow;
  const navReady = NAV_READY_MODES.includes(state.mode);
  const loc = state.localized;
  const onWorking = !!loc.id && loc.id === state.working.id;
  const trip = state.trip && !state.trip.ended ? state.trip : null;
  const passed = state.readiness.filter((r) => r.ok).length;
  const pct = state.readiness.length ? (100 * passed) / state.readiness.length : 0;
  const source = view === "live" && hasLive ? "live" : state.working.id;

  return (
    <>
      <PageHeader title="Dashboard" />
      <div className="grid grid-cols-12 gap-4 md:gap-6">
        <div className="col-span-12 space-y-4 md:space-y-6 xl:col-span-7">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-6">
            <Metric
              icon={<BIcon className="h-6 w-6" />}
              label="Battery"
              value={b === null ? "—" : `${Math.round(b)}%`}
              tone={bTone}
              badge={b === null ? "No data" : b > 40 ? "Good" : b > 20 ? "Low" : "Charge now"}
            />
            <Metric
              icon={<Footprints className="h-6 w-6" />}
              label="Motion mode"
              value={pretty(state.mode)}
              tone={navReady ? "success" : "warning"}
              badge={navReady ? "Can navigate" : "Not for navigation"}
            />
            <Metric
              icon={<LocateFixed className="h-6 w-6" />}
              label="Localization"
              value={onWorking ? state.working.name : loc.id ? "Other map" : "Not localized"}
              tone={onWorking ? "success" : loc.id ? "warning" : "error"}
              badge={onWorking ? "On working map" : loc.id ? "Relocalize" : "Relocalize"}
            />
            <Metric
              icon={<Navigation className="h-6 w-6" />}
              label="Navigation"
              value={pretty(state.nav.state)}
              tone={trip ? "primary" : "light"}
              badge={trip ? `→ ${trip.room}` : "No trip"}
            />
          </div>

          <Card className="px-5 pt-5 sm:px-6 sm:pt-6">
            <CardHeader
              title="Battery"
              subtitle="This session, sampled every 30 s"
              right={b !== null ? <Badge tone={bTone}>{Math.round(b)}% now</Badge> : undefined}
            />
            <div className="-mx-2 pb-3">
              <AreaChart data={state.history} />
            </div>
          </Card>
        </div>

        <div className="col-span-12 xl:col-span-5">
          <Card className="h-full bg-gray-100 dark:bg-white/[0.03]">
            <div className="rounded-2xl bg-white px-5 pb-8 pt-5 shadow-theme-sm sm:px-6 sm:pt-6 dark:bg-gray-900">
              <CardHeader
                title="Guide readiness"
                subtitle="Checks before the robot may guide a visitor"
                right={<Badge tone={state.ready ? "success" : "warning"}>{state.ready ? "Ready" : `${passed} / ${state.readiness.length}`}</Badge>}
              />
              <RadialGauge value={pct} label={state.ready ? "ready to guide" : "checks passed"} />
              <p className="mx-auto mb-6 mt-2 max-w-[380px] text-center text-sm text-gray-500 sm:text-base dark:text-gray-400">
                {state.ready
                  ? "All checks pass. Pick a room in Reception to guide a visitor."
                  : `${state.readiness.length - passed} check${state.readiness.length - passed === 1 ? "" : "s"} still failing - see below.`}
              </p>
              <Checklist items={state.readiness} />
            </div>
            <div className="flex items-center justify-center gap-5 px-6 py-4 sm:gap-8 sm:py-5">
              {[
                ["Working map", state.working.name || "none"],
                ["Rooms", String(rooms.length)],
                ["Maps stored", String(state.maps.length)],
              ].map(([k, v], i) => (
                <div key={k} className={cx("text-center", i > 0 && "border-l border-gray-200 pl-5 sm:pl-8 dark:border-gray-800")}>
                  <p className="mb-1 text-center text-theme-xs text-gray-500 sm:text-sm dark:text-gray-400">{k}</p>
                  <p className="max-w-[120px] truncate text-base font-semibold text-gray-800 sm:text-lg dark:text-white/90">{v}</p>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="col-span-12 xl:col-span-8">
          <Card className="px-5 pb-5 pt-5 sm:px-6 sm:pt-6">
            <CardHeader
              title="Map"
              subtitle={source === "live" ? "Live map from the robot (mapping in progress)" : state.working.id ? `${state.working.name} · working map` : "No working map yet"}
              right={
                <div className="w-[220px]">
                  <Segmented
                    value={source === "live" ? "live" : "working"}
                    onChange={setView}
                    options={[
                      { value: "working", label: "Working map", disabled: !state.working.id },
                      { value: "live", label: "Live", disabled: !hasLive },
                    ]}
                  />
                </div>
              }
            />
            <MapView
              source={source}
              rooms={source === "live" ? [] : rooms}
              target={trip?.room}
              empty={
                <Empty icon={<MapIcon className="h-6 w-6" />} title="No map to show">
                  Build one in Mapping, then set it as the working map.
                </Empty>
              }
            />
            <Legend items={source === "live" ? [LEGEND.robot, LEGEND.path, LEGEND.points, LEGEND.origin] : [LEGEND.robot, LEGEND.estimate, LEGEND.room, LEGEND.route, LEGEND.target]} />
          </Card>
        </div>

        <div className="col-span-12 xl:col-span-4">
          <Card className="h-full p-5 sm:p-6">
            <CardHeader title="Robot" subtitle="Live state from the robot" />
            <dl className="divide-y divide-gray-100 dark:divide-gray-800">
              {(
                [
                  ["Robot API", state.api.ok ? <Badge tone="success" dot>Online</Badge> : <Badge tone="error" dot>{state.api.ok === false ? "Offline" : "…"}</Badge>],
                  ["Live state", <Badge tone={state.live.status === "online" ? "success" : "error"} dot>{state.live.status} · {state.live.channels} ch</Badge>],
                  ["Robot state", pretty(state.robot_state)],
                  ["Task state", pretty(state.main_state)],
                  ["SLAM", pretty(state.slam_state) + (state.loc_running ? " · localizing" : "")],
                  ["Control", state.control || "—"],
                  ["Position", state.pose ? `${state.pose.x.toFixed(1)}, ${state.pose.y.toFixed(1)} m · ${deg(state.pose.yaw)}°` : "unknown"],
                  ["Trip", state.job && !state.job.ended ? `${state.job.name} · ${state.job.state}` : trip ? `${trip.room} · ${pretty(trip.state)} · ${fmtSecs(trip.elapsed)}` : "—"],
                ] as [string, ReactNode][]
              ).map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-4 py-3">
                  <dt className="text-theme-sm text-gray-500 dark:text-gray-400">{k}</dt>
                  <dd className="truncate text-right text-theme-sm font-medium text-gray-800 dark:text-white/90">{v}</dd>
                </div>
              ))}
            </dl>
            {state.api.ok === false && <p className="mt-3 break-words text-theme-xs text-error-600 dark:text-error-500">{state.api.error}</p>}
          </Card>
        </div>

        <div className="col-span-12">
          <Card className="overflow-hidden px-4 pb-3 pt-4 sm:px-6">
            <CardHeader
              title="Recent commands"
              subtitle="Everything this console sent to the robot (this session)"
              right={
                <a href="#/activity" className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-theme-sm font-medium text-gray-700 shadow-theme-xs hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-white/[0.03]">
                  See all <ArrowRight className="h-4 w-4" />
                </a>
              }
            />
            <CommandTable lines={log.slice(-6).reverse()} />
          </Card>
        </div>
      </div>
    </>
  );
}

const KIND: Record<string, Tone> = { COMMAND: "primary", OK: "success", FAILED: "error", DECLINED: "warning" };

export function CommandTable({ lines }: { lines: string[] }) {
  if (!lines.length) return <p className="py-8 text-center text-sm text-gray-500 dark:text-gray-400">No commands sent yet.</p>;
  return (
    <div className="max-w-full overflow-x-auto">
      <table className="min-w-full">
        <thead className="border-y border-gray-100 dark:border-gray-800">
          <tr>
            {["Time", "Result", "Details"].map((h) => (
              <th key={h} className="py-3 pr-4 text-left text-theme-xs font-medium text-gray-500 dark:text-gray-400">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
          {lines.map((l, i) => {
            const p = parseLog(l);
            return (
              <tr key={i}>
                <td className="py-3 pr-4 text-theme-sm whitespace-nowrap text-gray-500 dark:text-gray-400">{p.time}</td>
                <td className="py-3 pr-4">
                  <Badge tone={KIND[p.kind] ?? "light"}>{p.kind || "—"}</Badge>
                </td>
                <td className="py-3 pr-4 font-mono text-theme-xs break-all text-gray-700 dark:text-gray-300">{p.text}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
