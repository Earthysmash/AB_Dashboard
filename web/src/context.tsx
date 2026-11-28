import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, command, getJSON, type State } from "./api";

export type ToastKind = "success" | "error" | "warning" | "info";
/** A plain line, or a title with WHY it happened and WHAT TO TRY. */
export type ToastInput = string | { title: string; reason?: string; hint?: string; detail?: string };
export type Toast = {
  id: number; kind: ToastKind; title: string; reason?: string; hint?: string; detail?: string;
  duration: number; count: number; pinned: boolean; leaving: boolean; key: string; born: number;
};
export type ConfirmOpts = { title: string; lines?: string[]; ok?: string; danger?: boolean };
type ConfirmReq = ConfirmOpts & { resolve: (v: boolean) => void };

/** How long a notification stays before it slides out by itself (hover pauses, click keeps it). */
const DURATION: Record<ToastKind, number> = { success: 5000, info: 6000, warning: 10000, error: 14000 };
const MAX_TOASTS = 4;

const COMMAND_TITLES: Record<string, string> = {
  "start-mapping": "Couldn't start mapping", "discard-mapping": "Couldn't discard the mapping run", "save-mapping": "Couldn't save the map",
  "set-working": "Couldn't set the working map", relocalize: "Couldn't start relocalization", "relocalize-at": "Couldn't relocalize there",
  "stop-reloc": "Couldn't stop relocalization", navigate: "Couldn't start the trip", tour: "Couldn't start the tour",
  "nav-pause": "Couldn't pause the robot", "nav-resume": "Couldn't resume the robot", "nav-cancel": "Couldn't stop the robot's navigation",
};

/** Turn any caught error into a notification; the server's explanation wins over the fallback title. */
export function errorToast(e: unknown, fallbackTitle: string): ToastInput {
  if (e instanceof ApiError) return { title: e.title || fallbackTitle, reason: e.reason || e.message, hint: e.hint, detail: e.detail };
  const msg = (e as Error)?.message ?? String(e);
  if (/failed to fetch|networkerror|load failed/i.test(msg))
    return {
      title: fallbackTitle,
      reason: "The browser can't reach the console server on this PC (its window was closed, or it stopped).",
      hint: "Start it again with Start-X2-Console.bat.",
      detail: msg,
    };
  return { title: fallbackTitle, reason: msg };
}

type Ctx = {
  state: State | null;
  offline: boolean;
  refresh: () => void;
  dark: boolean;
  toggleDark: () => void;
  toasts: Toast[];
  notify: (kind: ToastKind, input: ToastInput) => void;
  dismiss: (id: number) => void;
  pin: (id: number) => void;
  /** Operator confirmation dialog - every command that changes the robot goes through it. */
  confirm: (o: ConfirmOpts) => Promise<boolean>;
  confirmReq: ConfirmReq | null;
  closeConfirm: (v: boolean) => void;
  /** Send a robot command (already confirmed); shows the result, or why it failed, as a notification. */
  run: (action: string, body?: object) => Promise<Record<string, unknown> | null>;
};

const AppContext = createContext<Ctx | null>(null);

export function useApp() {
  const c = useContext(AppContext);
  if (!c) throw new Error("useApp outside AppProvider");
  return c;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State | null>(null);
  const [offline, setOffline] = useState(false);
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirmReq, setConfirmReq] = useState<ConfirmReq | null>(null);
  const seq = useRef(0);

  const refresh = useCallback(() => {
    getJSON<State>("/api/state")
      .then((s) => {
        setState(s);
        setOffline(false);
      })
      .catch(() => setOffline(true));
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 1000);
    return () => clearInterval(t);
  }, [refresh]);

  const toggleDark = useCallback(() => {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("x2-theme", next ? "dark" : "light");
    } catch {
      /* storage blocked: theme just isn't remembered */
    }
    setDark(next);
  }, []);

  const dismiss = useCallback((id: number) => {
    setToasts((ts) => ts.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    setTimeout(() => setToasts((ts) => ts.filter((t) => t.id !== id)), 220);
  }, []);

  const pin = useCallback((id: number) => setToasts((ts) => ts.map((t) => (t.id === id ? { ...t, pinned: true } : t))), []);

  const notify = useCallback(
    (kind: ToastKind, input: ToastInput) => {
      const v = typeof input === "string" ? { title: input } : input;
      const key = `${kind}|${v.title}|${v.reason ?? ""}`;
      setToasts((ts) => {
        const same = ts.find((t) => t.key === key && !t.leaving);
        if (same) return ts.map((t) => (t === same ? { ...t, count: t.count + 1, born: Date.now(), pinned: false } : t)); // restart its timer
        const live = ts.filter((t) => !t.leaving);
        const drop = live.length >= MAX_TOASTS ? new Set(live.slice(0, live.length - MAX_TOASTS + 1).map((t) => t.id)) : new Set<number>();
        const next: Toast = { id: ++seq.current, kind, ...v, duration: DURATION[kind], count: 1, pinned: false, leaving: false, key, born: Date.now() };
        return [...ts.map((t) => (drop.has(t.id) ? { ...t, leaving: true } : t)), next];
      });
      setTimeout(() => setToasts((ts) => ts.filter((t) => !t.leaving)), 240); // remove the ones pushed out by the limit
    },
    [],
  );

  const confirm = useCallback(
    (o: ConfirmOpts) => new Promise<boolean>((resolve) => setConfirmReq({ ...o, resolve })),
    [],
  );
  const closeConfirm = useCallback(
    (v: boolean) => {
      confirmReq?.resolve(v);
      setConfirmReq(null);
    },
    [confirmReq],
  );

  const run = useCallback(
    async (action: string, body: object = {}) => {
      try {
        const r = await command(action, body);
        notify("success", String(r.message ?? "Done"));
        refresh();
        return r as Record<string, unknown>;
      } catch (e) {
        notify("error", errorToast(e, COMMAND_TITLES[action] ?? `Couldn't run ${action}`));
        refresh();
        return null;
      }
    },
    [notify, refresh],
  );

  return (
    <AppContext.Provider
      value={{ state, offline, refresh, dark, toggleDark, toasts, notify, dismiss, pin, confirm, confirmReq, closeConfirm, run }}
    >
      {children}
    </AppContext.Provider>
  );
}
