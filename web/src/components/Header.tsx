import { Bell, Bot, ChevronDown, Menu, Moon, OctagonX, Settings, Sun } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { getJSON } from "../api";
import { useApp } from "../context";
import { cx, parseLog } from "../util";
import { StatusDot, type Tone } from "./ui";

function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const f = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && close();
    document.addEventListener("mousedown", f);
    return () => document.removeEventListener("mousedown", f);
  }, [open, close]);
  return ref;
}

function Pill({ tone, label, value, pulse }: { tone: Tone; label: string; value: ReactNode; pulse?: boolean }) {
  return (
    <span className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-theme-sm dark:border-gray-800 dark:bg-gray-900">
      <StatusDot tone={tone} pulse={pulse} />
      <span className="text-gray-500 dark:text-gray-400">{label}</span>
      <span className="max-w-[160px] truncate font-medium text-gray-800 dark:text-white/90">{value}</span>
    </span>
  );
}

const KIND_TONE: Record<string, string> = {
  COMMAND: "bg-brand-500", OK: "bg-success-500", FAILED: "bg-error-500", DECLINED: "bg-warning-500",
};

export function Header({ onToggle }: { onToggle: () => void }) {
  const { state, dark, toggleDark, run } = useApp();
  const [bellOpen, setBellOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  const [seen, setSeen] = useState(0);
  const bellRef = useOutside(bellOpen, () => setBellOpen(false));
  const menuRef = useOutside(menuOpen, () => setMenuOpen(false));

  useEffect(() => {
    const load = () => getJSON<{ lines: string[] }>("/api/log").then((d) => setLines(d.lines)).catch(() => {});
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, []);

  const navigating = state && ["RUNNING", "PAUSED"].includes(state.nav.state);
  const unread = Math.max(0, lines.length - seen);
  const loc = state?.localized;
  const onWorking = !!loc?.id && loc.id === state?.working.id;

  return (
    <header className="sticky top-0 z-40 flex w-full border-b border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
      <div className="flex grow items-center justify-between gap-3 px-3 py-3 lg:px-6 lg:py-4">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onToggle}
            aria-label="Toggle sidebar"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-100 lg:h-11 lg:w-11 dark:border-gray-800 dark:text-gray-400 dark:hover:bg-white/5"
          >
            <Menu className="h-5 w-5" />
          </button>
          {state && (
            <div className="hidden min-w-0 items-center gap-2 lg:flex">
              <Pill tone={state.api.ok ? "success" : state.api.ok === false ? "error" : "light"} label="API" value={state.api.ok ? "Online" : state.api.ok === false ? "Offline" : "…"} />
              <Pill tone={state.live.status === "online" ? "success" : "error"} label="Live" value={state.live.status === "online" ? "Online" : "Offline"} />
              <Pill
                tone={onWorking ? "success" : loc?.id ? "warning" : "light"}
                label="Localized"
                value={onWorking ? state.working.name : loc?.id ? "Other map" : "No"}
              />
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 lg:gap-3">
          {navigating && (
            <button
              type="button"
              onClick={() => run("nav-cancel")}
              className="pulse-ring flex items-center gap-2 rounded-lg bg-error-500 px-4 py-2.5 text-sm font-semibold text-white shadow-theme-xs hover:bg-error-600"
            >
              <OctagonX className="h-5 w-5" />
              <span className="hidden sm:inline">STOP NAVIGATION</span>
              <span className="sm:hidden">STOP</span>
            </button>
          )}
          {state?.read_only && (
            <span className="hidden rounded-full bg-warning-50 px-3 py-1.5 text-theme-xs font-semibold text-warning-700 sm:inline dark:bg-warning-500/15 dark:text-orange-400">
              READ-ONLY
            </span>
          )}
          <button
            type="button"
            onClick={toggleDark}
            aria-label="Toggle dark mode"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 transition hover:bg-gray-100 hover:text-gray-700 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white"
          >
            {dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>

          <div className="relative" ref={bellRef}>
            <button
              type="button"
              aria-label="Recent commands"
              onClick={() => {
                setBellOpen((o) => !o);
                setSeen(lines.length);
              }}
              className="relative flex h-11 w-11 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 transition hover:bg-gray-100 hover:text-gray-700 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white"
            >
              {unread > 0 && (
                <span className="absolute right-0 top-0.5 z-10 flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-orange-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-orange-400" />
                </span>
              )}
              <Bell className="h-5 w-5" />
            </button>
            {bellOpen && (
              <div className="absolute right-0 mt-3 w-[340px] max-w-[calc(100vw-2rem)] rounded-2xl border border-gray-200 bg-white p-3 shadow-theme-lg dark:border-gray-800 dark:bg-gray-900">
                <div className="mb-3 flex items-center justify-between border-b border-gray-100 px-2 pb-3 dark:border-gray-800">
                  <h5 className="text-lg font-semibold text-gray-800 dark:text-white/90">Commands</h5>
                  <span className="text-theme-xs text-gray-500 dark:text-gray-400">this session</span>
                </div>
                <ul className="custom-scrollbar max-h-[320px] overflow-y-auto">
                  {lines.length === 0 && <li className="px-2 py-6 text-center text-sm text-gray-500 dark:text-gray-400">No commands sent yet</li>}
                  {lines
                    .slice(-8)
                    .reverse()
                    .map((l, i) => {
                      const p = parseLog(l);
                      return (
                        <li key={i} className="flex gap-3 rounded-lg px-2 py-2.5 hover:bg-gray-100 dark:hover:bg-white/5">
                          <span className={cx("mt-1.5 h-2 w-2 shrink-0 rounded-full", KIND_TONE[p.kind] ?? "bg-gray-400")} />
                          <span className="min-w-0">
                            <span className="block truncate text-theme-sm text-gray-800 dark:text-white/90">{p.text}</span>
                            <span className="text-theme-xs text-gray-500 dark:text-gray-400">
                              {p.kind} · {p.time}
                            </span>
                          </span>
                        </li>
                      );
                    })}
                </ul>
                <a
                  href="#/activity"
                  onClick={() => setBellOpen(false)}
                  className="mt-3 flex justify-center rounded-lg border border-gray-300 bg-white p-3 text-theme-sm font-medium text-gray-700 shadow-theme-xs hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700"
                >
                  View activity log
                </a>
              </div>
            )}
          </div>

          <div className="relative" ref={menuRef}>
            <button type="button" onClick={() => setMenuOpen((o) => !o)} className="flex items-center gap-3 text-gray-700 dark:text-gray-400">
              <span className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-brand-400">
                <Bot className="h-6 w-6" />
              </span>
              <span className="hidden text-theme-sm font-medium sm:block">X2 Ultra</span>
              <ChevronDown className={cx("hidden h-4 w-4 transition sm:block", menuOpen && "rotate-180")} />
            </button>
            {menuOpen && state && (
              <div className="absolute right-0 mt-4 w-[280px] rounded-2xl border border-gray-200 bg-white p-3 shadow-theme-lg dark:border-gray-800 dark:bg-gray-900">
                <div className="px-2 pb-3">
                  <span className="block text-theme-sm font-medium text-gray-700 dark:text-gray-300">AgiBot X2 Ultra</span>
                  <span className="mt-0.5 block text-theme-xs text-gray-500 dark:text-gray-400">
                    Mode {state.mode || "—"}
                    {state.control && ` · control ${state.control}`}
                  </span>
                </div>
                <div className="space-y-1 border-y border-gray-200 py-3 text-theme-sm dark:border-gray-800">
                  {[
                    ["Battery", state.battery !== null ? `${Math.round(state.battery)}%` : "—"],
                    ["Working map", state.working.name || "none"],
                    ["Console", `v${state.version}`],
                  ].map(([k, v]) => (
                    <div key={k} className="flex justify-between px-2 py-1">
                      <span className="text-gray-500 dark:text-gray-400">{k}</span>
                      <span className="font-medium text-gray-700 dark:text-gray-300">{v}</span>
                    </div>
                  ))}
                </div>
                <a
                  href="#/settings"
                  onClick={() => setMenuOpen(false)}
                  className="mt-3 flex items-center gap-3 rounded-lg px-3 py-2 text-theme-sm font-medium text-gray-700 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-white/5 dark:hover:text-gray-300"
                >
                  <Settings className="h-5 w-5 text-gray-500" />
                  Settings
                </a>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
