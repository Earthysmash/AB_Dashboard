import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { cx } from "../util";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx("rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03]", className)}>
      {children}
    </div>
  );
}

export function CardHeader({ title, subtitle, right }: { title: ReactNode; subtitle?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h3 className="text-lg font-semibold text-gray-800 dark:text-white/90">{title}</h3>
        {subtitle && <p className="mt-1 text-theme-sm text-gray-500 dark:text-gray-400">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

export type Tone = "primary" | "success" | "error" | "warning" | "info" | "light";
const BADGE: Record<Tone, string> = {
  primary: "bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-brand-400",
  success: "bg-success-50 text-success-600 dark:bg-success-500/15 dark:text-success-500",
  error: "bg-error-50 text-error-600 dark:bg-error-500/15 dark:text-error-500",
  warning: "bg-warning-50 text-warning-600 dark:bg-warning-500/15 dark:text-orange-400",
  info: "bg-blue-light-50 text-blue-light-500 dark:bg-blue-light-500/15 dark:text-blue-light-500",
  light: "bg-gray-100 text-gray-700 dark:bg-white/5 dark:text-white/80",
};
const DOT: Record<Tone, string> = {
  primary: "bg-brand-500", success: "bg-success-500", error: "bg-error-500", warning: "bg-warning-500",
  info: "bg-blue-light-500", light: "bg-gray-400",
};

export function Badge({ tone = "light", children, dot = false, className = "" }: {
  tone?: Tone; children: ReactNode; dot?: boolean; className?: string;
}) {
  return (
    <span className={cx("inline-flex items-center justify-center gap-1.5 rounded-full px-2.5 py-0.5 text-theme-xs font-medium whitespace-nowrap", BADGE[tone], className)}>
      {dot && <span className={cx("h-1.5 w-1.5 rounded-full", DOT[tone])} />}
      {children}
    </span>
  );
}

export function StatusDot({ tone, pulse = false }: { tone: Tone; pulse?: boolean }) {
  return (
    <span className="relative flex h-2 w-2">
      {pulse && <span className={cx("absolute inline-flex h-full w-full animate-ping rounded-full opacity-60", DOT[tone])} />}
      <span className={cx("relative inline-flex h-2 w-2 rounded-full", DOT[tone])} />
    </span>
  );
}

type BtnVariant = "primary" | "outline" | "danger" | "ghost" | "success";
const BTN: Record<BtnVariant, string> = {
  primary: "bg-brand-500 text-white shadow-theme-xs hover:bg-brand-600 disabled:bg-brand-300 dark:disabled:bg-brand-500/40",
  outline:
    "bg-white text-gray-700 ring-1 ring-inset ring-gray-300 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-700 dark:hover:bg-white/[0.03] dark:hover:text-gray-200",
  danger: "bg-error-500 text-white shadow-theme-xs hover:bg-error-600 disabled:bg-error-100 dark:disabled:bg-error-500/40",
  success: "bg-success-500 text-white shadow-theme-xs hover:bg-success-600",
  ghost: "text-gray-500 hover:bg-gray-100 hover:text-gray-700 dark:text-gray-400 dark:hover:bg-white/5 dark:hover:text-gray-200",
};

export function Button({ variant = "primary", size = "md", className = "", children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: BtnVariant; size?: "sm" | "md";
}) {
  return (
    <button
      type="button"
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-60",
        size === "sm" ? "px-3.5 py-2 text-theme-sm" : "px-5 py-3 text-sm",
        BTN[variant],
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function IconButton({ title, className = "", children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { title: string }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      className={cx(
        "inline-flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 text-gray-500 transition hover:bg-gray-100 hover:text-gray-700 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-800 dark:text-gray-400 dark:hover:bg-white/5 dark:hover:text-gray-200",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Toggle({ on, onChange, label, disabled = false }: { on: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="flex select-none items-center gap-3 text-left text-sm font-medium text-gray-700 disabled:opacity-50 dark:text-gray-400"
    >
      <span className="relative shrink-0">
        <span className={cx("block h-6 w-11 rounded-full transition duration-150", on ? "bg-brand-500" : "bg-gray-200 dark:bg-white/10")} />
        <span className={cx("absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-theme-sm transition duration-150", on ? "translate-x-5" : "translate-x-0")} />
      </span>
      {label}
    </button>
  );
}

const ALERT = {
  success: { box: "border-success-500 bg-success-50 dark:border-success-500/30 dark:bg-success-500/15", icon: "text-success-500", Icon: CheckCircle2 },
  error: { box: "border-error-500 bg-error-50 dark:border-error-500/30 dark:bg-error-500/15", icon: "text-error-500", Icon: XCircle },
  warning: { box: "border-warning-500 bg-warning-50 dark:border-warning-500/30 dark:bg-warning-500/15", icon: "text-warning-500", Icon: AlertTriangle },
  info: { box: "border-blue-light-500 bg-blue-light-50 dark:border-blue-light-500/30 dark:bg-blue-light-500/15", icon: "text-blue-light-500", Icon: Info },
};

export function Alert({ variant, title, children, className = "" }: {
  variant: keyof typeof ALERT; title: ReactNode; children?: ReactNode; className?: string;
}) {
  const a = ALERT[variant];
  return (
    <div className={cx("rounded-xl border p-4", a.box, className)}>
      <div className="flex items-start gap-3">
        <a.Icon className={cx("mt-0.5 h-5 w-5 shrink-0", a.icon)} />
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-semibold text-gray-800 dark:text-white/90">{title}</h4>
          {children && <div className="mt-1 text-sm text-gray-500 dark:text-gray-400">{children}</div>}
        </div>
      </div>
    </div>
  );
}

export function Label({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">
      {children}
    </label>
  );
}

export function Input({ className = "", ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cx(
        "h-11 w-full rounded-lg border border-gray-300 bg-transparent px-4 py-2.5 text-sm text-gray-800 shadow-theme-xs placeholder:text-gray-400 focus:border-brand-300 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90 dark:placeholder:text-white/30 dark:focus:border-brand-800",
        className,
      )}
      {...rest}
    />
  );
}

export function Segmented<T extends string>({ value, options, onChange }: {
  value: T; options: { value: T; label: ReactNode; disabled?: boolean }[]; onChange: (v: T) => void;
}) {
  return (
    <div className="flex items-center gap-0.5 rounded-lg bg-gray-100 p-0.5 dark:bg-gray-900">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={cx(
            "w-full rounded-md px-3 py-2 text-theme-sm font-medium whitespace-nowrap transition disabled:cursor-not-allowed disabled:opacity-40",
            value === o.value
              ? "bg-white text-gray-900 shadow-theme-xs dark:bg-gray-800 dark:text-white"
              : "text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-semibold text-gray-800 dark:text-white/90">{title}</h2>
      <div className="flex items-center gap-3">
        {children}
        <nav className="text-sm">
          <ol className="flex items-center gap-1.5">
            <li>
              <a className="text-gray-500 hover:text-brand-500 dark:text-gray-400" href="#/dashboard">
                Home
              </a>
            </li>
            <li className="text-gray-400">/</li>
            <li className="text-gray-800 dark:text-white/90">{title}</li>
          </ol>
        </nav>
      </div>
    </div>
  );
}

export function Checklist({ items }: { items: { ok: boolean; text: string }[] }) {
  return (
    <ul className="space-y-3">
      {items.map((it) => (
        <li key={it.text} className="flex items-start gap-3">
          {it.ok ? (
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success-500" />
          ) : (
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning-500" />
          )}
          <span className={cx("text-sm", it.ok ? "text-gray-700 dark:text-gray-300" : "text-gray-800 dark:text-white/90")}>{it.text}</span>
        </li>
      ))}
    </ul>
  );
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400">{icon}</div>
      <p className="text-sm font-medium text-gray-800 dark:text-white/90">{title}</p>
      {children && <p className="mt-1 max-w-sm text-sm text-gray-500 dark:text-gray-400">{children}</p>}
    </div>
  );
}
