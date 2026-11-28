import { AlertTriangle, CheckCircle2, Info, ShieldAlert, X, XCircle } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useApp, type Toast, type ToastKind } from "../context";
import { cx } from "../util";
import { Button } from "./ui";

export function Modal({ open, onClose, children, className = "max-w-[520px]" }: {
  open: boolean; onClose: () => void; children: ReactNode; className?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[99999] flex items-center justify-center overflow-y-auto p-4">
      <div className="fixed inset-0 h-full w-full bg-gray-400/50 backdrop-blur-[32px] dark:bg-gray-950/60" onClick={onClose} />
      <div role="dialog" aria-modal="true" className={cx("relative w-full rounded-3xl bg-white p-6 shadow-theme-lg lg:p-8 dark:bg-gray-900", className)}>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-gray-100 text-gray-400 transition hover:bg-gray-200 hover:text-gray-700 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>
        {children}
      </div>
    </div>
  );
}

/** The operator confirmation dialog (one at a time). */
export function ConfirmHost() {
  const { confirmReq, closeConfirm } = useApp();
  const r = confirmReq;
  return (
    <Modal open={!!r} onClose={() => closeConfirm(false)}>
      {r && (
        <div>
          <div
            className={cx(
              "mb-5 flex h-14 w-14 items-center justify-center rounded-full",
              r.danger ? "bg-error-50 text-error-500 dark:bg-error-500/15" : "bg-brand-50 text-brand-500 dark:bg-brand-500/15",
            )}
          >
            <ShieldAlert className="h-7 w-7" />
          </div>
          <h4 className="pr-10 text-xl font-semibold text-gray-800 dark:text-white/90">{r.title}</h4>
          {!!r.lines?.length && (
            <ul className="mt-3 space-y-2">
              {r.lines.map((l) => (
                <li key={l} className="flex gap-2 text-sm text-gray-500 dark:text-gray-400">
                  <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-gray-400" />
                  {l}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => closeConfirm(false)}>
              Cancel
            </Button>
            <Button variant={r.danger ? "danger" : "primary"} onClick={() => closeConfirm(true)} autoFocus>
              {r.ok ?? "Confirm"}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

const TOAST: Record<ToastKind, { Icon: typeof Info; icon: string; bar: string; edge: string }> = {
  success: { Icon: CheckCircle2, icon: "bg-success-50 text-success-600 dark:bg-success-500/15 dark:text-success-500", bar: "bg-success-500", edge: "border-l-success-500" },
  error: { Icon: XCircle, icon: "bg-error-50 text-error-600 dark:bg-error-500/15 dark:text-error-500", bar: "bg-error-500", edge: "border-l-error-500" },
  warning: { Icon: AlertTriangle, icon: "bg-warning-50 text-warning-600 dark:bg-warning-500/15 dark:text-orange-400", bar: "bg-warning-500", edge: "border-l-warning-500" },
  info: { Icon: Info, icon: "bg-blue-light-50 text-blue-light-500 dark:bg-blue-light-500/15", bar: "bg-blue-light-500", edge: "border-l-blue-light-500" },
};

function ToastCard({ t }: { t: Toast }) {
  const { dismiss, pin } = useApp();
  const [open, setOpen] = useState(false);
  const s = TOAST[t.kind];
  return (
    <div
      role={t.kind === "error" ? "alert" : "status"}
      onClick={() => !t.pinned && pin(t.id)}
      className={cx(
        "toast pointer-events-auto relative overflow-hidden rounded-2xl border border-l-4 border-gray-200 bg-white shadow-theme-lg dark:border-gray-800 dark:bg-gray-900",
        s.edge,
        t.leaving ? "toast-out" : "toast-in",
        !t.pinned && "cursor-pointer",
      )}
    >
      <div className="flex gap-3 p-4 pr-11">
        <span className={cx("flex h-9 w-9 shrink-0 items-center justify-center rounded-full", s.icon)}>
          <s.Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-sm font-semibold text-gray-800 dark:text-white/90">
            <span className="min-w-0 break-words">{t.title}</span>
            {t.count > 1 && <span className="shrink-0 rounded-full bg-gray-100 px-1.5 text-[11px] font-medium text-gray-600 dark:bg-white/10 dark:text-gray-300">×{t.count}</span>}
          </p>
          {t.reason && (
            <p className="mt-1.5 text-theme-sm break-words text-gray-600 dark:text-gray-400">
              {(t.kind === "error" || t.kind === "warning") && <span className="font-semibold text-gray-700 dark:text-gray-300">Why: </span>}
              {t.reason}
            </p>
          )}
          {t.hint && (
            <p className="mt-1 text-theme-sm break-words text-gray-600 dark:text-gray-400">
              <span className="font-semibold text-gray-700 dark:text-gray-300">Try: </span>
              {t.hint}
            </p>
          )}
          {t.detail && t.detail !== t.reason && (
            <div className="mt-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!t.pinned) pin(t.id);
                  setOpen((o) => !o);
                }}
                className="text-theme-xs font-medium text-gray-500 underline-offset-2 hover:text-gray-800 hover:underline dark:text-gray-400 dark:hover:text-white"
              >
                {open ? "Hide technical detail" : "Technical detail"}
              </button>
              {open && <p className="mt-1 max-h-28 overflow-auto rounded-lg bg-gray-50 p-2 font-mono text-[11px] break-all text-gray-600 custom-scrollbar dark:bg-white/[0.04] dark:text-gray-400">{t.detail}</p>}
            </div>
          )}
          {t.pinned && <p className="mt-2 text-theme-xs text-gray-400">Kept open - close with ×</p>}
        </div>
      </div>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={(e) => {
          e.stopPropagation();
          dismiss(t.id);
        }}
        className="absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-full text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/10 dark:hover:text-white"
      >
        <X className="h-4 w-4" />
      </button>
      {!t.pinned && !t.leaving && (
        <>
          <div className="absolute inset-x-0 bottom-0 h-1 bg-gray-100 dark:bg-white/5" />
          <div
            key={t.born}
            className={cx("toast-timer absolute inset-x-0 bottom-0 h-1", s.bar)}
            style={{ animationDuration: `${t.duration}ms` }}
            onAnimationEnd={() => dismiss(t.id)}
          />
        </>
      )}
    </div>
  );
}

/** Notifications, bottom-left. Each slides out when its bar runs out; hover pauses it, a click keeps it open. */
export function Toasts() {
  const { toasts } = useApp();
  return (
    <div aria-live="polite" className="pointer-events-none fixed bottom-4 left-4 z-[100000] flex w-[400px] max-w-[calc(100vw-2rem)] flex-col gap-3">
      {toasts.map((t) => (
        <ToastCard key={t.id} t={t} />
      ))}
    </div>
  );
}
