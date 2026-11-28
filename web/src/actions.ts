// Shared operator actions: guide a visitor to a waypoint, run a tour, and the data hooks they need.
import { useCallback, useEffect, useState } from "react";
import { deg, getJSON, type Plan, type Room, type Route } from "./api";
import { errorToast, useApp, type ToastInput, type ToastKind } from "./context";

const SPEED = "The robot avoids obstacles on the way. Speed is set by the robot: max 0.5 m/s forward (overall limit 0.8 m/s).";
const CLEAR = "Make sure the path is clear. STOP NAVIGATION is in the top bar.";

/** Waypoints of a map (stored on this PC); refreshed every 5 s and whenever `bump` changes. */
export function useRooms(mapId: string | null | undefined, bump = 0) {
  return useList<Room>(mapId ? `/api/rooms?map_id=${mapId}` : null, "rooms", bump);
}

export function useRoutes(mapId: string | null | undefined, bump = 0) {
  return useList<Route>(mapId ? `/api/routes?map_id=${mapId}` : null, "routes", bump);
}

function useList<T>(url: string | null, key: string, bump: number) {
  const [items, setItems] = useState<T[]>([]);
  useEffect(() => {
    if (!url) {
      setItems([]);
      return;
    }
    let gone = false;
    const load = () =>
      getJSON<Record<string, T[]>>(url)
        .then((d) => !gone && setItems(d[key] ?? []))
        .catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => {
      gone = true;
      clearInterval(t);
    };
  }, [url, key, bump]);
  return items;
}

/** "set by operator" -> "the position you set", "reached Lounge" -> "where it arrived (Lounge)" */
export function startLabel(source: string) {
  if (source === "set by operator") return "the robot position you set";
  if (source.startsWith("reached ")) return `where it arrived (${source.slice(8)})`;
  if (source.startsWith("robot")) return "the robot's live position";
  return source;
}

/** Describe how the console will route to a waypoint; null = do not go (a message was shown). */
async function routeLine(name: string, planner: string, poseKnown: boolean, notify: (k: ToastKind, t: ToastInput) => void) {
  if (planner !== "console") return "The robot plans the route itself (Settings → Planner).";
  try {
    const p = await getJSON<Plan>(`/api/plan?to=${encodeURIComponent(name)}`);
    const n = p.via.length - 1;
    return `Route planned by the console: ${p.length?.toFixed(1)} m, ${n} via-point${n === 1 ? "" : "s"}, starting from ${startLabel(p.start.source)}.`;
  } catch (e) {
    if (poseKnown) {
      notify("error", errorToast(e, `No route to ${name}`));
      return null;
    }
    return "Robot position unknown, so the robot plans the route itself. Set the robot position (Navigation) to use the console route.";
  }
}

function notReady(failing: string[]): ToastInput {
  return {
    title: "Not ready to guide a visitor",
    reason: failing.length ? `These checks failed: ${failing.join("; ")}.` : "Another trip or tour is still running.",
    hint: failing.length ? "Fix them in order - the Readiness checklist (Reception) shows each one." : "Wait for it, or stop it with STOP NAVIGATION.",
  };
}

export function useGuide() {
  const { state, confirm, run, notify } = useApp();
  return useCallback(
    async (room: Room) => {
      if (!state) return;
      if (!state.ready) {
        notify("warning", notReady(state.readiness.filter((r) => !r.ok).map((r) => r.text)));
        return;
      }
      const route = await routeLine(room.name, state.planner, !!state.pose, notify);
      if (route === null) return;
      const ok = await confirm({
        title: `Guide the visitor to "${room.name}"?`,
        lines: [`The robot walks to ${room.x.toFixed(2)} m, ${room.y.toFixed(2)} m on ${state.working.name} and turns to ${deg(room.yaw ?? 0)}°.`, route, SPEED, CLEAR],
        ok: "Go",
        danger: true,
      });
      if (ok) await run("navigate", { room: room.name });
    },
    [state, confirm, run, notify],
  );
}

export function useTour() {
  const { state, confirm, run, notify } = useApp();
  return useCallback(
    async (route: Route) => {
      if (!state) return;
      if (!state.ready) {
        notify("warning", notReady(state.readiness.filter((r) => !r.ok).map((r) => r.text)));
        return;
      }
      const first = await routeLine(route.stops[0]?.waypoint ?? "", state.planner, !!state.pose, notify);
      if (first === null) return;
      const ok = await confirm({
        title: `Start the tour "${route.name}"?`,
        lines: [
          `Stops in order: ${route.stops.map((s) => s.waypoint + (s.dwell ? ` (wait ${s.dwell} s)` : "")).join(" → ")}.`,
          `First leg - ${first}`,
          "Each next leg is planned when the robot arrives.",
          SPEED,
          CLEAR,
        ],
        ok: "Start tour",
        danger: true,
      });
      if (ok) await run("tour", { route: route.name });
    },
    [state, confirm, run, notify],
  );
}
