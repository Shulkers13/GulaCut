import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, X } from "lucide-react";
import { cn } from "../utils/cn";

export function Btn({
  children,
  onClick,
  title,
  active,
  disabled,
  variant = "ghost",
  className,
  type = "button",
}: {
  children: ReactNode;
  onClick?: (e: React.MouseEvent) => void;
  title?: string;
  active?: boolean;
  disabled?: boolean;
  variant?: "ghost" | "solid" | "primary" | "danger";
  className?: string;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type}
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1 text-[12px] transition-colors disabled:cursor-not-allowed disabled:opacity-40",
        variant === "ghost" && "text-fg hover:bg-bg3",
        variant === "solid" && "bg-bg3 text-fg hover:brightness-110 border border-line",
        variant === "primary" && "bg-acc text-white hover:brightness-110 font-medium",
        variant === "danger" && "bg-bad/15 text-bad hover:bg-bad/25 border border-bad/30",
        active && "bg-acc/20 text-acc ring-1 ring-acc/50",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 0.01,
  onChange,
  def,
  unit = "",
  digits,
  kf,
  title,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  def?: number;
  unit?: string;
  digits?: number;
  kf?: { active: boolean; has: boolean; toggle: () => void };
  title?: string;
}) {
  const d = digits ?? (step >= 1 ? 0 : step >= 0.1 ? 1 : 2);
  return (
    <div className="flex items-center gap-2 py-[3px]" title={title}>
      <button
        className={cn("w-[84px] shrink-0 truncate text-left text-[11px] text-mut hover:text-fg", def === undefined && "cursor-default")}
        onDoubleClick={() => def !== undefined && onChange(def)}
        title={def !== undefined ? "Clique duas vezes para restaurar o padrão" : undefined}
      >
        {label}
      </button>
      <input
        type="range"
        className="min-w-0 flex-1"
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(value) ? value : 0}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
      <input
        type="number"
        className="w-[62px] rounded border border-line bg-bg2 px-1 py-0.5 text-right text-[11px] outline-none focus:border-acc"
        step={step}
        value={Number.isFinite(value) ? Number(value.toFixed(d)) : 0}
        onChange={(e) => {
          const v = parseFloat(e.target.value);
          if (!isNaN(v)) onChange(v);
        }}
      />
      {unit && <span className="w-3 text-[10px] text-mut">{unit}</span>}
      {kf && (
        <button
          title={kf.has ? "Adicionar/atualizar keyframe no cursor" : "Ativar animação (keyframe)"}
          onClick={kf.toggle}
          className={cn("h-3.5 w-3.5 shrink-0 rotate-45 border", kf.has ? (kf.active ? "border-acc2 bg-acc2" : "border-acc2 bg-acc2/30") : "border-mut/60 hover:border-acc2")}
        />
      )}
    </div>
  );
}

export function Section({ title, children, open: o = true, right }: { title: string; children: ReactNode; open?: boolean; right?: ReactNode }) {
  const [open, setOpen] = useState(o);
  return (
    <div className="border-b border-line">
      <div className="flex w-full items-center justify-between px-3 py-2 hover:bg-bg2/60">
        <button className="flex flex-1 items-center gap-1 text-left text-[11px] font-semibold uppercase tracking-wide text-mut" onClick={() => setOpen(!open)}>
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          {title}
        </button>
        {right}
      </div>
      {open && <div className="px-3 pb-3">{children}</div>}
    </div>
  );
}

export function Select<T extends string | number>({
  value,
  onChange,
  options,
  className,
  title,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  className?: string;
  title?: string;
}) {
  return (
    <select
      title={title}
      value={value}
      onChange={(e) => {
        const o = options.find((x) => String(x.value) === e.target.value);
        if (o) onChange(o.value);
      }}
      className={cn("rounded border border-line bg-bg2 px-1.5 py-1 text-[12px] outline-none focus:border-acc", className)}
    >
      {options.map((o) => (
        <option key={String(o.value)} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Check({ label, checked, onChange, title }: { label: string; checked: boolean; onChange: (v: boolean) => void; title?: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 py-0.5 text-[12px]" title={title}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-[var(--acc)]" />
      {label}
    </label>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 py-[3px]">
      <span className="w-[84px] shrink-0 text-[11px] text-mut">{label}</span>
      <div className="flex min-w-0 flex-1 items-center gap-1.5">{children}</div>
    </div>
  );
}

export function NumField({ value, onChange, step = 0.1, min, max, className }: { value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; className?: string }) {
  const [txt, setTxt] = useState(String(value));
  useEffect(() => setTxt(String(Number(value.toFixed(3)))), [value]);
  return (
    <input
      type="number"
      step={step}
      min={min}
      max={max}
      value={txt}
      onChange={(e) => {
        setTxt(e.target.value);
        const v = parseFloat(e.target.value);
        if (!isNaN(v)) onChange(v);
      }}
      className={cn("w-20 rounded border border-line bg-bg2 px-1.5 py-0.5 text-[12px] outline-none focus:border-acc", className)}
    />
  );
}

export function TextField({ value, onChange, className, placeholder }: { value: string; onChange: (v: string) => void; className?: string; placeholder?: string }) {
  return (
    <input
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className={cn("min-w-0 rounded border border-line bg-bg2 px-1.5 py-1 text-[12px] outline-none focus:border-acc", className)}
    />
  );
}

export function Modal({ title, onClose, children, width = 640 }: { title: string; onClose: () => void; children: ReactNode; width?: number }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pop flex max-h-[92vh] flex-col overflow-hidden rounded-xl border border-line bg-bg1 shadow-2xl" style={{ width, maxWidth: "100%" }}>
        <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
          <h2 className="text-[14px] font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded p-1 text-mut hover:bg-bg3 hover:text-fg" title="Fechar (Esc)">
            <X size={16} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">{children}</div>
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; icon?: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex shrink-0 overflow-x-auto border-b border-line bg-bg1">
      {tabs.map((t) => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            "flex shrink-0 items-center gap-1 border-b-2 px-2 py-2 text-[11px] transition-colors",
            value === t.id ? "border-acc text-fg" : "border-transparent text-mut hover:text-fg",
          )}
        >
          {t.icon}
          {t.label}
        </button>
      ))}
    </div>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => (
  <div className="flex h-full items-center justify-center p-6 text-center text-[12px] text-mut">{children}</div>
);
