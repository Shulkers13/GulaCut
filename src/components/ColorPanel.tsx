import { useRef, useState } from "react";
import { useStore } from "../store";
import * as A from "../actions";
import { defaultColor } from "../lib/defaults";
import { curveFn } from "../engine/grade";
import { pickFiles } from "../lib/pick";
import { Btn, Empty, Section, Select, Slider } from "./ui";
import type { ColorParams } from "../types";
import { cn } from "../utils/cn";

function ColorWheel({ label, value, onChange }: { label: string; value: [number, number]; onChange: (v: [number, number]) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const set = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    let x = ((e.clientX - r.left) / r.width) * 2 - 1;
    let y = -(((e.clientY - r.top) / r.height) * 2 - 1);
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    onChange([Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
  };
  return (
    <div className="flex flex-col items-center gap-1">
      <div
        ref={ref}
        className="relative h-[84px] w-[84px] cursor-crosshair touch-none rounded-full border border-line"
        style={{ background: "radial-gradient(circle, #808080 0%, transparent 70%), conic-gradient(from 90deg, #f00, #f0f, #00f, #0ff, #0f0, #ff0, #f00)" }}
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          set(e);
        }}
        onPointerMove={(e) => e.buttons === 1 && set(e)}
        onDoubleClick={() => onChange([0, 0])}
        title="Arraste para ajustar • duplo clique para zerar"
      >
        <div className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow" style={{ left: `${50 + value[0] * 50}%`, top: `${50 - value[1] * 50}%`, background: "rgba(0,0,0,.4)" }} />
      </div>
      <span className="text-[10px] text-mut">{label}</span>
    </div>
  );
}

function CurveEditor({ ys, color, onChange }: { ys: number[]; color: string; onChange: (ys: number[]) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<number | null>(null);
  const S = 180;
  const f = curveFn(ys);
  const path = Array.from({ length: 41 }, (_, i) => `${i === 0 ? "M" : "L"}${(i / 40) * S},${S - f(i / 40) * S}`).join(" ");
  const upd = (e: React.PointerEvent) => {
    if (drag.current === null) return;
    const r = svg.current!.getBoundingClientRect();
    const y = Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height));
    const n = [...ys];
    n[drag.current] = Math.round(y * 1000) / 1000;
    onChange(n);
  };
  return (
    <svg
      ref={svg}
      viewBox={`0 0 ${S} ${S}`}
      className="h-[180px] w-[180px] touch-none rounded border border-line bg-bg2"
      onPointerMove={upd}
      onPointerUp={() => (drag.current = null)}
      onPointerLeave={() => (drag.current = null)}
    >
      {[0.25, 0.5, 0.75].map((g) => (
        <g key={g} stroke="var(--line)" strokeWidth="1">
          <line x1={g * S} y1={0} x2={g * S} y2={S} />
          <line x1={0} y1={g * S} x2={S} y2={g * S} />
        </g>
      ))}
      <line x1={0} y1={S} x2={S} y2={0} stroke="var(--mut)" strokeDasharray="3 3" opacity={0.5} />
      <path d={path} fill="none" stroke={color} strokeWidth={2} />
      {ys.map((y, i) => (
        <circle
          key={i}
          cx={(i / (ys.length - 1)) * S}
          cy={S - y * S}
          r={6}
          fill={color}
          stroke="#fff"
          strokeWidth={1.5}
          className="cursor-ns-resize"
          onPointerDown={(e) => {
            (e.target as Element).setPointerCapture(e.pointerId);
            drag.current = i;
          }}
          onDoubleClick={() => {
            const n = [...ys];
            n[i] = i * 0.25;
            onChange(n);
          }}
        />
      ))}
    </svg>
  );
}

const BUILTIN: { name: string; c: Partial<ColorParams> }[] = [
  { name: "Cinematográfico", c: { contrast: 0.15, saturation: -0.05, lift: [-0.45, 0.05], gain: [0.4, 0.2], blacks: 0.1 } },
  { name: "Vintage", c: { contrast: -0.1, saturation: -0.2, temperature: 0.3, blacks: 0.35, tint: 0.1 } },
  { name: "P&B contrastado", c: { saturation: -1, contrast: 0.3, highlights: 0.1 } },
  { name: "Vívido", c: { saturation: 0.35, contrast: 0.15, highlights: -0.1, shadows: 0.1 } },
  { name: "Frio", c: { temperature: -0.35, saturation: 0.05 } },
  { name: "Quente", c: { temperature: 0.35, saturation: 0.1 } },
  { name: "Esmaecido", c: { contrast: -0.2, saturation: -0.25, blacks: 0.4, brightness: 0.05 } },
];

export function ColorPanel() {
  const sel = useStore((s) => s.selection);
  const clip = useStore((s) => s.project.clips.find((c) => c.id === s.selection[0]));
  const luts = useStore((s) => s.project.luts);
  const compare = useStore((s) => s.compare);
  const [ch, setCh] = useState<"m" | "r" | "g" | "b">("m");
  const [, tick] = useState(0);
  if (!clip || clip.type === "audio") return <Empty>Selecione um clipe de vídeo, imagem ou texto para corrigir as cores.</Empty>;
  const c = clip.color;
  const ids = sel;
  const set = (patch: Partial<ColorParams>) => A.patchColor(ids, patch, `color:${Object.keys(patch).join()}:${ids.join()}`);
  const S = (label: string, k: keyof ColorParams, min = -1, max = 1) => <Slider label={label} value={c[k] as number} min={min} max={max} step={0.01} def={0} onChange={(v) => set({ [k]: v } as Partial<ColorParams>)} />;
  const presets = A.loadPresets<ColorParams>("cf:colorpresets");
  const curveColors = { m: "#e5e7eb", r: "#f87171", g: "#4ade80", b: "#60a5fa" };

  return (
    <div>
      <div className="flex flex-wrap gap-1 border-b border-line p-2">
        <Btn variant="primary" onClick={() => A.autoColor(clip.id)} title="Analisa o quadro e ajusta níveis, saturação e balanço de branco">
          Auto
        </Btn>
        <Btn active={compare} onClick={() => useStore.setState({ compare: !compare })} title="Divide o monitor: esquerda sem correção, direita com correção (C)">
          Antes / Depois
        </Btn>
        <Btn variant="solid" onClick={() => A.patchClips(ids, { color: defaultColor() }, "Redefinir cor")}>
          Redefinir
        </Btn>
      </div>
      <Section title="Básico">
        {S("Exposição (EV)", "exposure", -2, 2)}
        {S("Brilho", "brightness")}
        {S("Contraste", "contrast")}
        {S("Saturação", "saturation")}
        {S("Temperatura", "temperature")}
        {S("Matiz (°)", "hue", -180, 180)}
        {S("Tonalidade", "tint")}
      </Section>
      <Section title="Tons">
        {S("Sombras", "shadows")}
        {S("Realces", "highlights")}
        {S("Brancos", "whites")}
        {S("Pretos", "blacks")}
      </Section>
      <Section title="Rodas de cor">
        <div className="flex justify-around">
          <ColorWheel label="Lift (sombras)" value={c.lift} onChange={(v) => set({ lift: v })} />
          <ColorWheel label="Gamma (meios)" value={c.gamma} onChange={(v) => set({ gamma: v })} />
          <ColorWheel label="Gain (luzes)" value={c.gain} onChange={(v) => set({ gain: v })} />
        </div>
      </Section>
      <Section title="Curvas RGB" open={false}>
        <div className="mb-2 flex gap-1">
          {(["m", "r", "g", "b"] as const).map((k) => (
            <Btn key={k} active={ch === k} onClick={() => setCh(k)} variant="solid">
              {k === "m" ? "Mestre" : k.toUpperCase()}
            </Btn>
          ))}
          <Btn onClick={() => set({ curves: { ...c.curves, [ch]: [0, 0.25, 0.5, 0.75, 1] } })}>Zerar</Btn>
        </div>
        <CurveEditor ys={c.curves[ch]} color={curveColors[ch]} onChange={(ys) => set({ curves: { ...c.curves, [ch]: ys } })} />
        <p className="mt-1 text-[10.5px] text-mut">Arraste os pontos verticalmente. Duplo clique restaura o ponto.</p>
      </Section>
      <Section title="LUT (.cube)" open={false}>
        <div className="flex items-center gap-1">
          <Select
            value={c.lutId}
            onChange={(v) => set({ lutId: v })}
            options={[{ value: "", label: "Nenhuma" }, ...Object.entries(luts).map(([id, l]) => ({ value: id, label: l.name }))]}
            className="flex-1"
          />
          <Btn variant="solid" onClick={() => pickFiles(".cube", false, (f) => void A.importLut(f[0]))}>
            Importar…
          </Btn>
        </div>
        {c.lutId && <Slider label="Intensidade" value={c.lutAmount} min={0} max={1} step={0.01} def={1} onChange={(v) => set({ lutAmount: v })} />}
      </Section>
      <Section title="Predefinições">
        <div className="flex flex-wrap gap-1">
          {BUILTIN.map((p) => (
            <Btn key={p.name} variant="solid" onClick={() => A.patchClips(ids, { color: { ...defaultColor(), ...p.c } }, `Look ${p.name}`)}>
              {p.name}
            </Btn>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {presets.map((p) => (
            <span key={p.name} className="inline-flex overflow-hidden rounded-md border border-line">
              <button className="bg-bg2 px-2 py-1 text-[12px] hover:bg-bg3" onClick={() => A.patchClips(ids, { color: structuredClone(p.data) }, `Look ${p.name}`)}>
                {p.name}
              </button>
              <button
                className={cn("bg-bg2 px-1.5 text-mut hover:bg-bg3 hover:text-bad")}
                onClick={() => {
                  A.deletePreset("cf:colorpresets", p.name);
                  tick((x) => x + 1);
                }}
                title="Excluir"
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <Btn
          variant="solid"
          className="mt-2"
          onClick={() => {
            const n = prompt("Nome da predefinição de cor:");
            if (n) {
              A.savePreset("cf:colorpresets", n, c);
              tick((x) => x + 1);
            }
          }}
        >
          Salvar correção atual como predefinição
        </Btn>
        <p className="mt-2 text-[10.5px] text-mut">Ajuste HSL por faixa de cor não está disponível nesta versão.</p>
      </Section>
    </div>
  );
}
