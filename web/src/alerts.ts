// Pop up a notification when something important changes on its own: the robot connection, the live state,
// the console server, a trip/tour ending, relocalization succeeding or timing out. Each says WHY.
import { useEffect, useRef } from "react";
import { useApp } from "./context";
import { fmtSecs } from "./util";

type Seen = {
  apiOk?: boolean | null;
  live?: string;
  offline?: boolean;
  job?: string;
  reloc?: string;
};

export function useEventAlerts() {
  const { state, offline, notify } = useApp();
  const seen = useRef<Seen>({});

  // the console server itself (this PC)
  useEffect(() => {
    const was = seen.current.offline;
    seen.current.offline = offline;
    if (offline && !was)
      notify("error", {
        title: "Console server not answering",
        reason: `The browser can't reach the console at ${window.location.origin}: its window was closed, or it stopped.`,
        hint: "Start it again with Start-X2-Console.bat - this page reconnects by itself.",
      });
    else if (!offline && was) notify("success", { title: "Console server back", reason: "The page is receiving robot data again." });
  }, [offline, notify]);

  useEffect(() => {
    if (!state) return;
    const s = seen.current;

    // robot API (maps, localization, navigation)
    const apiWas = s.apiOk;
    if (state.api.ok === false && apiWas !== false)
      notify("error", {
        title: apiWas === true ? "Lost connection to the robot" : "Can't connect to the robot",
        reason: state.api.reason || state.api.error,
        hint: state.api.hint,
        detail: state.api.error,
      });
    else if (state.api.ok === true && apiWas === false)
      notify("success", { title: "Robot connected", reason: "The robot's API answers again (maps, localization, navigation)." });
    s.apiOk = state.api.ok;

    // live robot state over MQTT (battery, mode, localization)
    const liveWas = s.live;
    if (state.live.status === "offline" && liveWas !== "offline")
      notify("warning", {
        title: liveWas === "online" ? "Live robot state lost" : "Can't get the live robot state",
        reason: state.live.reason || state.live.error || "The robot's MQTT broker (10.0.1.40:1883) doesn't answer.",
        hint: state.live.hint || "Battery, mode and localization stay unknown until it reconnects; the console retries on its own.",
        detail: state.live.error,
      });
    else if (state.live.status === "online" && liveWas === "offline")
      notify("success", { title: "Live robot state connected", reason: "Battery, mode and localization are updating again." });
    s.live = state.live.status;

    // trip / tour finished
    const j = state.job;
    if (j?.ended) {
      const key = `${j.started}|${j.state}`;
      if (s.job !== undefined && s.job !== key) {
        const what = j.kind === "tour" ? `Tour "${j.name}"` : `Trip to ${j.name}`;
        if (j.state === "failed")
          notify("error", { title: `${what} stopped`, reason: j.reason ? `${j.message} ${j.reason}` : j.message, hint: j.hint });
        else if (j.state === "done") notify("success", { title: j.message || `${what} finished`, reason: `Took ${fmtSecs(j.elapsed)}.` });
        else if (j.state === "cancelled") notify("info", { title: `${what} stopped`, reason: j.message });
      }
      s.job = key;
    } else if (j) s.job = `${j.started}|running`;
    else s.job = "";

    // relocalization result
    const r = state.reloc;
    if (r?.ended) {
      const key = `${r.started}|${r.result}`;
      if (s.reloc !== undefined && s.reloc !== key) {
        if (r.result === "success") notify("success", { title: `Localized on ${r.name}`, reason: `The robot found its position after ${fmtSecs(r.elapsed)}.` });
        else if (r.result === "timeout")
          notify("warning", {
            title: "Relocalization not confirmed",
            reason: `The robot did not report being localized on ${r.name} within ${state.reloc_timeout} s.`,
            hint: "Make sure it stands still inside the mapped area, ideally near where mapping started, then try again - or point its position in Navigation.",
          });
      }
      s.reloc = key;
    } else s.reloc = r ? `${r.started}|running` : "";
  }, [state, notify]);
}
