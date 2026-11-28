export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function fmtSecs(s: number) {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

/** "STAND_DEFAULT" -> "Stand default", "MAIN_STATE_IDLE:SUB_STATE_NONE" -> "Idle" */
export function pretty(s: string | null | undefined) {
  if (!s) return "—";
  const main = s.split(":")[0].replace(/^(MAIN_STATE_|SUB_STATE_|PncServiceState_)/, "");
  const words = main.toLowerCase().split("_").filter(Boolean);
  if (!words.length) return "—";
  return words.map((w, i) => (i === 0 ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
}

export type LogLine = { time: string; kind: string; text: string };

export function parseLog(line: string): LogLine {
  const m = line.match(/^(\d\d:\d\d:\d\d)\s+(\S+)\s+(.*)$/);
  return m ? { time: m[1], kind: m[2], text: m[3] } : { time: "", kind: "", text: line };
}

export function clock(t: number) {
  return new Date(t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export const NAV_READY_MODES = ["STAND_DEFAULT", "LOCOMOTION_DEFAULT"];
