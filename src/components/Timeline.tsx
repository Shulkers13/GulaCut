import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  ClipboardPaste,
  Copy,
  Eye,
  EyeOff,
  Flag,
  Link2,
  Lock,
  Magnet,
  MoveHorizontal,
  Plus,
  Redo2,
  Scissors,
  Trash2,
  Undo2,
  Unlink2,
  Unlock,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
  CopyPlus,
  ArrowRightToLine,
} from "lucide-react";
import { getState, setState, useStore } from "../store";
import * as A from "../actions";
import { engine } from "../engine/engine";
import { PEAK_RATE } from "../engine/media";
import { clamp, fmtShort, uid } from "../lib/util";
import type { Clip, MediaItem, Project, Track } from "../types";
import { Btn } from "./ui";
import { cn } from "../utils/cn";

const HEADER = 172;
const RULER = 26;
const trackH = (t: Track) => (t.kind === "text" ? 38 : 58);

const CLIP_COLORS: Record<string, string> = {
  video: "#3b6fd9",
  image: "#8b5cf6",
  audio: "#1f9d6b",
  text: "#d97706",
  shape: "#db2777",
};

function Waveform({ peaks, from, to, width, height, color }: { peaks: Float32Array; from: number; to: number; width: number; height: number; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const w = Math.max(1, Math.min(4096, Math.floor(width)));
    c.width = w;
    c.height = height;
    const x = c.getContext("2d")!;
    x.clearRect(0, 0, w, height);
    x.fillStyle = color;
    const total = Math.max(0.001, to - from);
    for (let px = 0; px < w; px++) {
      const t0 = from + (px / w) * total;
      const t1 = from + ((px + 1) / w) * total;
      const i0 = Math.floor(t0 * PEAK_RATE);
      const i1 = Math.max(i0 + 1, Math.ceil(t1 * PEAK_RATE));
      let m = 0;
      for (let i = i0; i < i1 && i < peaks.length; i++) if (peaks[i] > m) m = peaks[i];
      const h = Math.max(1, Math.min(1, Math.sqrt(m)) * height * 0.95);
      x.fillRect(px, (height - h) / 2, 1, h);
    }
  }, [peaks, from, to, width, height, color]);
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 h-full w-full" />;
}

interface ClipViewProps {
  clip: Clip;
  selected: boolean;
  locked: boolean;
  pps: number;
  h: number;
  top: number;
  media?: MediaItem;
  onDown: (e: React.PointerEvent, mode: "move" | "trimL" | "trimR") => void;
}

const ClipView = memo(function ClipView({ clip, selected, locked, pps, h, top, media, onDown }: ClipViewProps) {
  const w = Math.max(3, clip.duration * pps);
  const color = CLIP_COLORS[clip.type];
  const showWave = media?.peaks && (clip.type === "audio" || clip.type === "video");
  return (
    <div
      className={cn(
        "absolute overflow-hidden rounded-[5px] border text-white",
        selected ? "z-10 border-white ring-2 ring-acc" : "border-black/40",
        locked && "opacity-60",
      )}
      style={{ left: clip.start * pps, width: w, top: top + 3, height: h - 6, background: color }}
      onPointerDown={(e) => onDown(e, "move")}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("application/x-effect") || e.dataTransfer.types.includes("application/x-trans")) e.preventDefault();
      }}
      onDrop={(e) => {
        const fx = e.dataTransfer.getData("application/x-effect");
        const tr = e.dataTransfer.getData("application/x-trans");
        if (fx) {
          e.preventDefault();
          e.stopPropagation();
          A.addEffect(fx, [clip.id]);
        } else if (tr) {
          e.preventDefault();
          e.stopPropagation();
          const r = e.currentTarget.getBoundingClientRect();
          A.applyTransition(tr, e.clientX - r.left < r.width / 2 ? "in" : "out", [clip.id]);
        }
      }}
      title={`${clip.label || clip.type}\nInício ${clip.start.toFixed(2)}s · Duração ${clip.duration.toFixed(2)}s`}
    >
      {media?.thumb && clip.type !== "audio" && (
        <div className="absolute inset-0 opacity-60" style={{ backgroundImage: `url(${media.thumb})`, backgroundSize: "auto 100%", backgroundRepeat: "repeat-x" }} />
      )}
      {showWave && <Waveform peaks={media!.peaks!} from={clip.inPoint} to={clip.inPoint + clip.duration * clip.speed} width={w} height={h - 8} color={clip.type === "audio" ? "rgba(255,255,255,.75)" : "rgba(255,255,255,.5)"} />}
      {clip.type === "video" && media?.peaks && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/40" />}
      <div className="pointer-events-none absolute left-1.5 top-0.5 flex max-w-full items-center gap-1 text-[10.5px] font-medium drop-shadow">
        {clip.group && <Link2 size={10} />}
        <span className="truncate" style={{ maxWidth: Math.max(0, w - 14) }}>
          {clip.type === "text" ? clip.text?.content.split("\n")[0] : clip.label}
        </span>
      </div>
      <div className="pointer-events-none absolute bottom-0.5 left-1.5 flex gap-1 text-[9px]">
        {clip.speed !== 1 && <span className="rounded bg-black/60 px-1">{clip.speed.toFixed(2)}×</span>}
        {clip.effects.length > 0 && <span className="rounded bg-black/60 px-1">fx {clip.effects.length}</span>}
        {Object.values(clip.kf).some((k) => k && k.length) && <span className="rounded bg-black/60 px-1">◆</span>}
      </div>
      {clip.transIn && <div className="pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r from-white/60 to-transparent" style={{ width: clip.transIn.duration * pps }} />}
      {clip.transOut && <div className="pointer-events-none absolute inset-y-0 right-0 bg-gradient-to-l from-white/60 to-transparent" style={{ width: clip.transOut.duration * pps }} />}
      <div className="absolute inset-y-0 left-0 w-[7px] cursor-ew-resize bg-white/0 hover:bg-white/50" onPointerDown={(e) => onDown(e, "trimL")} />
      <div className="absolute inset-y-0 right-0 w-[7px] cursor-ew-resize bg-white/0 hover:bg-white/50" onPointerDown={(e) => onDown(e, "trimR")} />
    </div>
  );
});

interface Gesture {
  mode: "move" | "trimL" | "trimR" | "scrub" | "marker";
  sx: number;
  sy: number;
  primary: string;
  ids: string[];
  snapshot: Project;
  points: number[];
  key: string;
  moved: boolean;
  markerId?: string;
}

function Playhead() {
  const t = useStore((s) => s.playhead);
  const pps = useStore((s) => s.pps);
  const playing = useStore((s) => s.playing);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!playing) return;
    const sc = ref.current?.closest("[data-tl-scroll]") as HTMLElement | null;
    if (!sc) return;
    const x = HEADER + t * pps;
    if (x > sc.scrollLeft + sc.clientWidth - 60 || x < sc.scrollLeft + HEADER) sc.scrollLeft = Math.max(0, x - HEADER - 80);
  }, [t, pps, playing]);
  return (
    <div ref={ref} className="pointer-events-none absolute bottom-0 top-0 z-30" style={{ left: HEADER + t * pps }}>
      <div className="absolute -left-[6px] top-0 h-0 w-0 border-x-[6px] border-t-[9px] border-x-transparent border-t-red-500" style={{ top: RULER - 10 }} />
      <div className="absolute bottom-0 top-0 w-px bg-red-500" style={{ top: RULER - 2 }} />
    </div>
  );
}

export function Timeline() {
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.selection);
  const pps = useStore((s) => s.pps);
  const snap = useStore((s) => s.snap);
  const ripple = useStore((s) => s.ripple);
  const media = useStore((s) => s.media);
  const inPoint = useStore((s) => s.inPoint);
  const outPoint = useStore((s) => s.outPoint);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const g = useRef<Gesture | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [vw, setVw] = useState(1200);
  const mediaMap = useMemo(() => new Map(media.map((m) => [m.id, m])), [media]);

  // geometry
  const offsets = useMemo(() => {
    const o: number[] = [];
    let y = RULER;
    for (const t of project.tracks) {
      o.push(y);
      y += trackH(t);
    }
    return { tops: o, total: y };
  }, [project.tracks]);

  const dur = project.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
  const widthSec = Math.max(dur + 30, vw / pps);
  const totalW = widthSec * pps;

  useEffect(() => {
    const el = scroller.current!;
    const ro = new ResizeObserver(() => setVw(el.clientWidth - HEADER));
    ro.observe(el);
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
        const f = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        setState({ pps: clamp(getState().pps * f, 4, 600) });
      }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener("wheel", wheel);
    };
  }, []);

  const timeFromX = (clientX: number) => {
    const r = content.current!.getBoundingClientRect();
    return Math.max(0, (clientX - r.left - HEADER) / getState().pps);
  };
  const trackAtY = (clientY: number): Track | null => {
    const r = content.current!.getBoundingClientRect();
    const y = clientY - r.top;
    const p = getState().project;
    let acc = RULER;
    for (const t of p.tracks) {
      if (y >= acc && y < acc + trackH(t)) return t;
      acc += trackH(t);
    }
    return null;
  };

  // ---------------- gestures
  const startGesture = (e: React.PointerEvent, clip: Clip, mode: "move" | "trimL" | "trimR") => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const s = getState();
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    if (additive && s.selection.includes(clip.id)) {
      A.selectClip(clip.id, true);
      return;
    }
    if (!s.selection.includes(clip.id) || mode !== "move") A.selectClip(clip.id, additive);
    const locked = s.project.tracks.find((t) => t.id === clip.trackId)?.locked;
    if (locked) return;
    const ids = mode === "move" ? getState().selection : [clip.id];
    const pts = new Set<number>([0, s.playhead]);
    for (const m of s.project.markers) pts.add(m.t);
    for (const c of s.project.clips) {
      if (ids.includes(c.id)) continue;
      pts.add(c.start);
      pts.add(c.start + c.duration);
    }
    g.current = { mode, sx: e.clientX, sy: e.clientY, primary: clip.id, ids, snapshot: s.project, points: [...pts], key: "g:" + uid(), moved: false };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const snapAdj = (times: number[], gs: Gesture): number | null => {
    const s = getState();
    if (!s.snap) return null;
    const th = 10 / s.pps;
    let best: number | null = null;
    for (const t of times)
      for (const p of gs.points) {
        const d = p - t;
        if (Math.abs(d) < th && (best === null || Math.abs(d) < Math.abs(best))) best = d;
      }
    return best;
  };

  const onMove = (e: PointerEvent) => {
    const gs = g.current;
    if (!gs) return;
    const s = getState();
    const fps = s.project.fps;
    const q = (t: number) => Math.round(t * fps) / fps;
    if (gs.mode === "scrub") {
      engine.seek(q(timeFromX(e.clientX)));
      return;
    }
    if (!gs.moved && Math.abs(e.clientX - gs.sx) < 3 && Math.abs(e.clientY - gs.sy) < 3) return;
    gs.moved = true;
    const dx = (e.clientX - gs.sx) / s.pps;
    const snap0 = gs.snapshot;
    if (gs.mode === "marker") {
      const m0 = snap0.markers.find((m) => m.id === gs.markerId);
      if (!m0) return;
      let nt = q(Math.max(0, m0.t + dx));
      const a = snapAdj([nt], gs);
      if (a !== null) nt += a;
      A.edit("Mover marcador", () => ({ ...snap0, markers: snap0.markers.map((m) => (m.id === m0.id ? { ...m, t: nt } : m)) }), gs.key);
      return;
    }
    const orig = new Map(snap0.clips.filter((c) => gs.ids.includes(c.id)).map((c) => [c.id, c]));
    const pr = orig.get(gs.primary)!;
    if (gs.mode === "move") {
      let ns = q(pr.start + dx);
      const a = snapAdj([ns, ns + pr.duration], gs);
      if (a !== null) ns += a;
      let delta = ns - pr.start;
      const minStart = Math.min(...[...orig.values()].map((c) => c.start));
      delta = Math.max(delta, -minStart);
      let newTrack: string | undefined;
      if (orig.size === 1) {
        const t = trackAtY(e.clientY);
        if (t && !t.locked && t.id !== pr.trackId && ((pr.type === "audio") === (t.kind === "audio"))) newTrack = t.id;
      }
      A.edit(
        "Mover clipes",
        () => ({
          ...snap0,
          clips: snap0.clips.map((c) => {
            const o = orig.get(c.id);
            return o ? { ...c, start: Math.max(0, o.start + delta), trackId: newTrack ?? o.trackId } : c;
          }),
        }),
        gs.key,
      );
    } else if (gs.mode === "trimL") {
      let ns = q(Math.max(0, pr.start + dx));
      const a = snapAdj([ns], gs);
      if (a !== null) ns += a;
      let d = ns - pr.start;
      const isMedia = pr.type === "video" || pr.type === "audio";
      if (isMedia) d = Math.max(d, -pr.inPoint / pr.speed);
      d = clamp(d, -pr.start, pr.duration - 0.1);
      A.edit(
        "Aparar início",
        () => ({
          ...snap0,
          clips: snap0.clips.map((c) =>
            c.id === pr.id
              ? { ...c, start: pr.start + d, duration: pr.duration - d, inPoint: isMedia ? pr.inPoint + d * pr.speed : pr.inPoint, kf: d === 0 ? c.kf : shiftKf(c, d) }
              : c,
          ),
        }),
        gs.key,
      );
    } else if (gs.mode === "trimR") {
      let ne = q(pr.start + pr.duration + dx);
      const a = snapAdj([ne], gs);
      if (a !== null) ne += a;
      let nd = Math.max(0.1, ne - pr.start);
      const m = mediaMap.get(pr.mediaId ?? "");
      if ((pr.type === "video" || pr.type === "audio") && m && m.duration > 0) nd = Math.min(nd, (m.duration - pr.inPoint) / pr.speed);
      const shift = nd - pr.duration;
      const rip = getState().ripple;
      const endOld = pr.start + pr.duration;
      A.edit(
        rip ? "Ripple Edit" : "Aparar fim",
        () => ({
          ...snap0,
          clips: snap0.clips.map((c) => {
            if (c.id === pr.id) return { ...c, duration: nd };
            if (rip && c.trackId === pr.trackId && c.start >= endOld - 1e-6) return { ...c, start: Math.max(0, c.start + shift) };
            return c;
          }),
        }),
        gs.key,
      );
    }
  };

  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    g.current = null;
  };

  const startScrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const s = getState();
    if (s.playing) engine.pause();
    const fps = s.project.fps;
    engine.seek(Math.round(timeFromX(e.clientX) * fps) / fps);
    g.current = { mode: "scrub", sx: e.clientX, sy: e.clientY, primary: "", ids: [], snapshot: s.project, points: [], key: "", moved: false };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const onBackground = (e: React.PointerEvent) => {
    if (!(e.shiftKey || e.ctrlKey)) setState({ selection: [] });
    startScrub(e);
  };

  const startMarker = (e: React.PointerEvent, id: string) => {
    e.stopPropagation();
    const s = getState();
    g.current = { mode: "marker", markerId: id, sx: e.clientX, sy: e.clientY, primary: "", ids: [], snapshot: s.project, points: [0, s.playhead, ...s.project.clips.flatMap((c) => [c.start, c.start + c.duration])], key: "g:" + uid(), moved: false };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const onDrop = (e: React.DragEvent) => {
    const id = e.dataTransfer.getData("application/x-media");
    if (!id) return;
    e.preventDefault();
    const t = trackAtY(e.clientY);
    const fps = getState().project.fps;
    A.addMediaClip(id, { time: Math.round(timeFromX(e.clientX) * fps) / fps, trackId: t?.id });
  };

  // ruler ticks
  const ticks = useMemo(() => {
    const steps = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800];
    const step = steps.find((x) => x * pps >= 70) ?? 1800;
    const arr: number[] = [];
    for (let t = 0; t <= widthSec; t += step) arr.push(t);
    return { step, arr };
  }, [pps, widthSec]);

  const ts = project.tracks;

  return (
    <div className="flex h-full min-h-0 flex-col bg-bg1">
      {/* toolbar */}
      <div className="flex shrink-0 flex-wrap items-center gap-0.5 border-b border-line px-2 py-1">
        <Btn onClick={A.undo} disabled={!canUndo} title="Desfazer (Ctrl+Z)">
          <Undo2 size={14} />
        </Btn>
        <Btn onClick={A.redo} disabled={!canRedo} title="Refazer (Ctrl+Shift+Z)">
          <Redo2 size={14} />
        </Btn>
        <span className="mx-1 h-4 w-px bg-line" />
        <Btn onClick={A.splitAtPlayhead} title="Dividir no cursor (S)">
          <Scissors size={14} /> Dividir
        </Btn>
        <Btn onClick={() => A.deleteSelection(false)} disabled={!selection.length} title="Excluir (Del)">
          <Trash2 size={14} />
        </Btn>
        <Btn onClick={() => A.deleteSelection(true)} disabled={!selection.length} title="Ripple Delete: exclui e fecha o espaço (Shift+Del)">
          <ArrowRightToLine size={14} /> Ripple
        </Btn>
        <Btn onClick={A.duplicateSelection} disabled={!selection.length} title="Duplicar (Ctrl+D)">
          <CopyPlus size={14} />
        </Btn>
        <Btn onClick={A.copySelection} disabled={!selection.length} title="Copiar (Ctrl+C)">
          <Copy size={14} />
        </Btn>
        <Btn onClick={A.pasteClips} title="Colar no cursor (Ctrl+V)">
          <ClipboardPaste size={14} />
        </Btn>
        <Btn onClick={A.groupSelection} disabled={selection.length < 2} title="Agrupar (Ctrl+G)">
          <Link2 size={14} />
        </Btn>
        <Btn onClick={A.ungroupSelection} disabled={!selection.length} title="Desagrupar (Ctrl+Shift+G)">
          <Unlink2 size={14} />
        </Btn>
        <span className="mx-1 h-4 w-px bg-line" />
        <Btn onClick={() => A.addMarker()} title="Adicionar marcador (M)">
          <Flag size={14} />
        </Btn>
        <Btn active={snap} onClick={() => setState({ snap: !snap })} title="Snap magnético (N)">
          <Magnet size={14} /> Snap
        </Btn>
        <Btn active={ripple} onClick={() => setState({ ripple: !ripple })} title="Modo Ripple: aparar o fim empurra os clipes seguintes (R)">
          <MoveHorizontal size={14} /> Ripple
        </Btn>
        <Btn onClick={A.setIn} title="Ponto de entrada (I)" className={inPoint !== null ? "text-acc2" : ""}>
          I
        </Btn>
        <Btn onClick={A.setOut} title="Ponto de saída (O)" className={outPoint !== null ? "text-acc2" : ""}>
          O
        </Btn>
        {(inPoint !== null || outPoint !== null) && (
          <Btn onClick={A.clearInOut} title="Limpar entrada/saída (Alt+X)">
            ✕
          </Btn>
        )}
        <span className="mx-1 h-4 w-px bg-line" />
        <select
          className="rounded border border-line bg-bg2 px-1 py-0.5 text-[11px]"
          value=""
          onChange={(e) => e.target.value && A.addTrack(e.target.value as "video" | "audio" | "text")}
          title="Adicionar faixa"
        >
          <option value="">+ Faixa…</option>
          <option value="video">Faixa de vídeo</option>
          <option value="audio">Faixa de áudio</option>
          <option value="text">Faixa de texto</option>
        </select>
        <div className="ml-auto flex items-center gap-1.5 text-mut">
          <ZoomOut size={14} />
          <input type="range" min={Math.log(4)} max={Math.log(600)} step={0.01} value={Math.log(pps)} onChange={(e) => setState({ pps: Math.exp(+e.target.value) })} className="w-28" title="Zoom da Timeline (Ctrl + roda do mouse)" />
          <ZoomIn size={14} />
          <span className="w-16 text-right text-[10px]">{ticks.step >= 1 ? `${ticks.step}s/marca` : `${ticks.step * 1000}ms`}</span>
        </div>
      </div>

      {/* body */}
      <div ref={scroller} data-tl-scroll className="relative min-h-0 flex-1 overflow-auto" onDragOver={(e) => e.dataTransfer.types.includes("application/x-media") && e.preventDefault()} onDrop={onDrop}>
        <div ref={content} className="relative" style={{ width: HEADER + totalW, height: Math.max(offsets.total, 120) }}>
          {/* ruler */}
          <div className="sticky top-0 z-20 flex" style={{ height: RULER, width: HEADER + totalW }}>
            <div className="sticky left-0 z-30 flex items-center justify-between border-b border-r border-line bg-bg1 px-2 text-[10px] text-mut" style={{ width: HEADER }}>
              <span>Faixas</span>
              <span>{project.fps} fps</span>
            </div>
            <div className="relative flex-1 cursor-pointer border-b border-line bg-bg2" onPointerDown={startScrub}>
              {inPoint !== null || outPoint !== null ? (
                <div className="absolute inset-y-0 bg-acc/25" style={{ left: (inPoint ?? 0) * pps, width: ((outPoint ?? dur) - (inPoint ?? 0)) * pps }} />
              ) : null}
              {ticks.arr.map((t) => (
                <div key={t} className="absolute bottom-0 top-0 border-l border-line pl-1 text-[9.5px] text-mut" style={{ left: t * pps }}>
                  {fmtShort(t)}
                  {ticks.step < 1 && `.${Math.round((t % 1) * 100)}`}
                </div>
              ))}
              {project.markers.map((m) => (
                <div
                  key={m.id}
                  className="group absolute top-0 z-10 -translate-x-1/2 cursor-ew-resize"
                  style={{ left: m.t * pps }}
                  onPointerDown={(e) => startMarker(e, m.id)}
                  onDoubleClick={() => {
                    const n = prompt("Nome do marcador (vazio para excluir):", m.label);
                    if (n === null) return;
                    if (n.trim() === "") A.removeMarker(m.id);
                    else A.renameMarker(m.id, n);
                  }}
                  title={`${m.label} — arraste para mover, duplo clique para renomear/excluir`}
                >
                  <Flag size={13} className="fill-yellow-400 text-yellow-400" />
                </div>
              ))}
            </div>
          </div>

          {/* tracks */}
          {ts.map((t, i) => (
            <div key={t.id} className="absolute left-0 flex" style={{ top: offsets.tops[i], height: trackH(t), width: HEADER + totalW }}>
              <div className="sticky left-0 z-40 flex items-center gap-1 border-b border-r border-line bg-bg1 px-1.5" style={{ width: HEADER, height: trackH(t) }}>
                <span className={cn("h-6 w-1 shrink-0 rounded", t.kind === "video" ? "bg-blue-500" : t.kind === "audio" ? "bg-emerald-500" : "bg-amber-500")} />
                {renaming === t.id ? (
                  <input
                    autoFocus
                    defaultValue={t.name}
                    className="w-full min-w-0 rounded border border-acc bg-bg2 px-1 text-[11px] outline-none"
                    onBlur={(e) => {
                      A.patchTrack(t.id, { name: e.target.value || t.name });
                      setRenaming(null);
                    }}
                    onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                  />
                ) : (
                  <span className="min-w-0 flex-1 truncate text-[11px]" onDoubleClick={() => setRenaming(t.id)} title="Duplo clique para renomear">
                    {t.name}
                  </span>
                )}
                <button className={cn("rounded p-0.5 hover:bg-bg3", t.locked ? "text-yellow-400" : "text-mut")} onClick={() => A.patchTrack(t.id, { locked: !t.locked })} title={t.locked ? "Desbloquear faixa" : "Bloquear faixa"}>
                  {t.locked ? <Lock size={12} /> : <Unlock size={12} />}
                </button>
                <button className={cn("rounded p-0.5 hover:bg-bg3", t.hidden ? "text-bad" : "text-mut")} onClick={() => A.patchTrack(t.id, { hidden: !t.hidden })} title={t.kind === "audio" ? (t.hidden ? "Reativar áudio" : "Silenciar faixa") : t.hidden ? "Mostrar faixa" : "Ocultar faixa"}>
                  {t.kind === "audio" ? t.hidden ? <VolumeX size={12} /> : <Volume2 size={12} /> : t.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
                </button>
                <button className="rounded p-0.5 text-mut hover:bg-bg3 hover:text-bad" onClick={() => A.removeTrack(t.id)} title="Excluir faixa">
                  <Trash2 size={12} />
                </button>
              </div>
              <div className={cn("relative flex-1 border-b border-line", t.hidden && "opacity-40", i % 2 ? "bg-bg1" : "bg-bg0/40")} onPointerDown={onBackground} />
            </div>
          ))}

          {/* clips (absolute across lanes) */}
          <div className="absolute" style={{ left: HEADER, top: 0, width: totalW, height: offsets.total, pointerEvents: "none" }}>
            <div className="relative h-full w-full" style={{ pointerEvents: "none" }}>
              {project.clips.map((c) => {
                const ti = ts.findIndex((t) => t.id === c.trackId);
                if (ti < 0) return null;
                return (
                  <div key={c.id} style={{ pointerEvents: "auto" }}>
                    <ClipView clip={c} selected={selection.includes(c.id)} locked={ts[ti].locked} pps={pps} h={trackH(ts[ti])} top={offsets.tops[ti]} media={mediaMap.get(c.mediaId ?? "")} onDown={(e, mode) => startGesture(e, c, mode)} />
                  </div>
                );
              })}
            </div>
          </div>

          {project.clips.length === 0 && (
            <div className="pointer-events-none absolute z-10 flex items-center justify-center text-[12px] text-mut" style={{ left: HEADER, right: 0, top: RULER, bottom: 0 }}>
              <span className="flex items-center gap-1 rounded-lg border border-dashed border-line bg-bg1/80 px-4 py-2">
                <Plus size={14} /> Arraste mídias da biblioteca para as faixas (ou dê duplo clique na mídia)
              </span>
            </div>
          )}
          <Playhead />
        </div>
      </div>
    </div>
  );
}

function shiftKf(c: Clip, d: number): Clip["kf"] {
  const out: Clip["kf"] = {};
  for (const k of Object.keys(c.kf) as (keyof Clip["kf"])[]) out[k] = c.kf[k]!.map((x) => ({ ...x, t: x.t - d }));
  return out;
}
