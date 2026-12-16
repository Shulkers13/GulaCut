import { useEffect, useRef, useState } from "react";
import { Columns2, Pause, Play, Repeat, SkipBack, SkipForward, Square, StepBack, StepForward, Volume2 } from "lucide-react";
import { useStore } from "../store";
import * as A from "../actions";
import { engine } from "../engine/engine";
import { fmtTime } from "../lib/util";
import { Btn, Select } from "./ui";
import { cn } from "../utils/cn";

function Meter() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    let v = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const l = engine.level();
      v = Math.max(l, v * 0.9);
      if (ref.current) ref.current.style.width = `${Math.min(100, v * 120)}%`;
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="h-1.5 w-20 overflow-hidden rounded bg-bg3" title="Nível de áudio (master)">
      <div ref={ref} className="h-full bg-gradient-to-r from-ok via-yellow-400 to-bad" />
    </div>
  );
}

function Timecode() {
  const t = useStore((s) => s.playhead);
  const fps = useStore((s) => s.project.fps);
  return <div className="font-mono text-[15px] tracking-wider text-acc2">{fmtTime(t, fps)}</div>;
}

export function Preview() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const playing = useStore((s) => s.playing);
  const loop = useStore((s) => s.loop);
  const compare = useStore((s) => s.compare);
  const scale = useStore((s) => s.previewScale);
  const stats = useStore((s) => s.stats);
  const project = useStore((s) => s.project);
  const [vol, setVol] = useState(1);
  const drag = useRef<{ id: string; x0: number; y0: number; cx: number; cy: number; k: number } | null>(null);

  useEffect(() => {
    engine.setTarget(canvas.current);
    return () => engine.setTarget(null);
  }, []);

  const empty = project.clips.length === 0;

  const down = (e: React.PointerEvent) => {
    const s = useStore.getState();
    if (s.selection.length !== 1) return;
    const c = s.project.clips.find((x) => x.id === s.selection[0]);
    if (!c || c.type === "audio") return;
    const rect = canvas.current!.getBoundingClientRect();
    const k = s.project.width / rect.width;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: c.id, x0: e.clientX, y0: e.clientY, cx: c.x, cy: c.y, k };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    A.setProp([d.id], "x", Math.round(d.cx + (e.clientX - d.x0) * d.k), "Mover no monitor");
    A.setProp([d.id], "y", Math.round(d.cy + (e.clientY - d.y0) * d.k), "Mover no monitor");
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-bg0">
      <div className="relative flex min-h-0 flex-1 items-center justify-center p-3">
        <div className="checker relative h-full w-full">
          <canvas
            ref={canvas}
            className="absolute inset-0 h-full w-full cursor-move rounded object-contain shadow-2xl"
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={() => (drag.current = null)}
            title="Arraste para reposicionar o clipe selecionado"
          />
        </div>
        {empty && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-center text-[12px] text-white/60">
            <div className="rounded-lg bg-black/50 px-4 py-3">
              Importe mídias e arraste-as para a Timeline.
              <br />A pré-visualização reproduz o projeto em tempo real.
            </div>
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t border-line bg-bg1 px-3 py-1.5">
        <Timecode />
        <div className="mx-2 flex items-center gap-0.5">
          <Btn onClick={() => engine.seek(0)} title="Início (Home)">
            <SkipBack size={15} />
          </Btn>
          <Btn onClick={() => engine.step(-1)} title="Quadro anterior (←)">
            <StepBack size={15} />
          </Btn>
          <Btn variant="primary" onClick={() => engine.toggle()} title="Reproduzir/Pausar (Espaço)" className="h-8 w-9">
            {playing ? <Pause size={16} /> : <Play size={16} />}
          </Btn>
          <Btn
            onClick={() => {
              engine.pause();
              engine.seek(useStore.getState().inPoint ?? 0);
            }}
            title="Parar"
          >
            <Square size={14} />
          </Btn>
          <Btn onClick={() => engine.step(1)} title="Próximo quadro (→)">
            <StepForward size={15} />
          </Btn>
          <Btn onClick={() => engine.seek(engine.duration)} title="Fim (End)">
            <SkipForward size={15} />
          </Btn>
          <Btn active={loop} onClick={() => useStore.setState({ loop: !loop })} title="Repetir (L)">
            <Repeat size={14} />
          </Btn>
          <Btn active={compare} onClick={() => useStore.setState({ compare: !compare })} title="Comparar antes/depois do clipe selecionado (C)">
            <Columns2 size={14} />
          </Btn>
        </div>
        <div className="ml-auto flex items-center gap-3 text-[11px] text-mut">
          <span title="Quadros por segundo renderizados / tempo médio de renderização / quadros atrasados" className={cn(stats.fps && stats.fps < project.fps * 0.8 && playing ? "text-bad" : "")}>
            {stats.fps} fps · {stats.ms} ms · {stats.dropped} atrasos
          </span>
          <Select
            value={scale}
            onChange={A.setPreviewScale}
            title="Qualidade da pré-visualização"
            options={[
              { value: 0.25, label: "Prévia 25%" },
              { value: 0.5, label: "Prévia 50%" },
              { value: 0.75, label: "Prévia 75%" },
              { value: 1, label: "Prévia 100%" },
            ]}
          />
          <Meter />
          <div className="flex items-center gap-1" title="Volume master">
            <Volume2 size={14} />
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.01}
              value={vol}
              className="w-16"
              onChange={(e) => {
                setVol(+e.target.value);
                engine.setMasterVolume(+e.target.value);
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
