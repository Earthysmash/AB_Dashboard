import { useEffect, useState, type ReactNode } from "react";
import { Modal } from "./Overlays";
import { Input, Label } from "./ui";

export function Compass({ deg, size = 64 }: { deg: number; size?: number }) {
  const a = (deg * Math.PI) / 180;
  return (
    <svg viewBox="0 0 64 64" style={{ width: size, height: size }} className="shrink-0">
      <circle cx="32" cy="32" r="28" className="fill-gray-50 stroke-gray-200 dark:fill-gray-800 dark:stroke-gray-700" strokeWidth="2" />
      {[0, 90, 180, 270].map((t) => (
        <line key={t} x1={32 + Math.cos((t * Math.PI) / 180) * 24} y1={32 - Math.sin((t * Math.PI) / 180) * 24} x2={32 + Math.cos((t * Math.PI) / 180) * 28} y2={32 - Math.sin((t * Math.PI) / 180) * 28} className="stroke-gray-300 dark:stroke-gray-600" strokeWidth="2" />
      ))}
      <text x="60" y="35" textAnchor="end" className="fill-gray-400 text-[7px]">+x</text>
      <text x="32" y="11" textAnchor="middle" className="fill-gray-400 text-[7px]">+y</text>
      <line x1="32" y1="32" x2={32 + Math.cos(a) * 20} y2={32 - Math.sin(a) * 20} stroke="#EE46BC" strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="32" cy="32" r="4" fill="#EE46BC" />
    </svg>
  );
}

/** Heading in degrees (0 = map +x, 90 = map +y, counter-clockwise), with a dial, slider and number field. */
export function HeadingField({ value, onChange, id = "heading" }: { value: number; onChange: (v: number) => void; id?: string }) {
  return (
    <div className="flex items-center gap-4">
      <Compass deg={value} />
      <div className="flex-1">
        <input type="range" min={-180} max={180} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-brand-500" aria-label="Heading slider" />
        <div className="mt-2 flex items-center gap-2">
          <Input id={id} type="number" min={-180} max={180} value={value} onChange={(e) => onChange(Math.max(-180, Math.min(180, Number(e.target.value) || 0)))} className="h-9 w-24" />
          <span className="text-theme-xs text-gray-500 dark:text-gray-400">° · 0 = map +x, 90 = map +y</span>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {[0, 90, 180, -90].map((d) => (
            <button key={d} type="button" onClick={() => onChange(d)} className="rounded-md border border-gray-200 px-2 py-0.5 text-theme-xs text-gray-600 hover:bg-gray-100 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-white/5">
              {d}°
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export type PoseValue = { name: string; x: number; y: number; yawDeg: number };

/** Modal to enter or edit a pose: optional name, x / y in metres, heading. `actions` renders the buttons. */
export function PoseModal({ open, title, subtitle, initial, withName = true, onClose, actions }: {
  open: boolean; title: string; subtitle?: string; initial: PoseValue; withName?: boolean; onClose: () => void;
  actions: (v: PoseValue) => ReactNode;
}) {
  const [v, setV] = useState(initial);
  const { name, x, y, yawDeg } = initial;
  useEffect(() => {
    if (open) setV({ name, x, y, yawDeg });
  }, [open, name, x, y, yawDeg]);
  return (
    <Modal open={open} onClose={onClose}>
      <form onSubmit={(e) => e.preventDefault()}>
        <h4 className="mb-1 pr-10 text-xl font-semibold text-gray-800 dark:text-white/90">{title}</h4>
        {subtitle && <p className="mb-6 text-sm text-gray-500 dark:text-gray-400">{subtitle}</p>}
        {withName && (
          <div className="mb-5">
            <Label htmlFor="pose-name">Name</Label>
            <Input id="pose-name" autoFocus value={v.name} maxLength={40} placeholder="e.g. Meeting room A" onChange={(e) => setV({ ...v, name: e.target.value })} />
          </div>
        )}
        <div className="mb-5 grid grid-cols-2 gap-4">
          <div>
            <Label htmlFor="pose-x">x (m)</Label>
            <Input id="pose-x" type="number" step={0.05} value={v.x} onChange={(e) => setV({ ...v, x: Number(e.target.value) })} />
          </div>
          <div>
            <Label htmlFor="pose-y">y (m)</Label>
            <Input id="pose-y" type="number" step={0.05} value={v.y} onChange={(e) => setV({ ...v, y: Number(e.target.value) })} />
          </div>
        </div>
        <Label htmlFor="pose-heading">Heading</Label>
        <HeadingField id="pose-heading" value={v.yawDeg} onChange={(yawDeg) => setV({ ...v, yawDeg })} />
        <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">{actions(v)}</div>
      </form>
    </Modal>
  );
}
