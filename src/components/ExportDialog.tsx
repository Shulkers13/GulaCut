import { useMemo, useRef, useState } from "react";
import { Download, Loader2, X } from "lucide-react";
import { useStore } from "../store";
import * as A from "../actions";
import { audioFormats, exportFrame, exportSupported, runExport, videoFormats, type ExportProgress } from "../engine/exporter";
import { downloadBlob, fmtBytes, fmtShort } from "../lib/util";
import { projectDuration } from "../lib/defaults";
import { isDesktop, transcodeRecording } from "../native";
import { Btn, Check, Modal, NumField, Row, Select, TextField } from "./ui";

const HEIGHTS = [
  { v: 360, l: "360p" },
  { v: 480, l: "480p" },
  { v: 720, l: "720p (HD)" },
  { v: 1080, l: "1080p (Full HD)" },
  { v: 1440, l: "1440p (2K)" },
  { v: 2160, l: "2160p (4K)" },
];
const FPS = [24, 25, 30, 50, 60, 120];
const QUALITY = { low: 0.05, mid: 0.09, high: 0.15, max: 0.24 } as const;

const PRESETS: { name: string; h: number; fps: number; q: keyof typeof QUALITY; ab: number }[] = [
  { name: "YouTube 1080p", h: 1080, fps: 30, q: "high", ab: 192 },
  { name: "YouTube 4K", h: 2160, fps: 30, q: "high", ab: 256 },
  { name: "Redes sociais (720p)", h: 720, fps: 30, q: "mid", ab: 128 },
  { name: "WhatsApp / leve (480p)", h: 480, fps: 24, q: "low", ab: 96 },
  { name: "Máxima qualidade 1080p60", h: 1080, fps: 60, q: "max", ab: 320 },
];

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project);
  const inPoint = useStore((s) => s.inPoint);
  const outPoint = useStore((s) => s.outPoint);
  const vf = useMemo(videoFormats, []);
  const af = useMemo(audioFormats, []);
  const [mode, setMode] = useState<"video" | "audio" | "image">("video");
  const [fmtId, setFmtId] = useState(vf[0]?.id ?? "");
  const [afmtId, setAfmtId] = useState(af[0]?.id ?? "");
  const [height, setHeight] = useState(Math.min(1080, project.height));
  const [custom, setCustom] = useState(false);
  const [cw, setCw] = useState(project.width);
  const [fps, setFps] = useState(project.fps);
  const [quality, setQuality] = useState<keyof typeof QUALITY | "custom">("high");
  const [mbps, setMbps] = useState(8);
  const [abps, setAbps] = useState(192);
  const [range, setRange] = useState<"all" | "inout" | "custom">("all");
  const [rs, setRs] = useState(0);
  const [re, setRe] = useState(projectDuration(project));
  const [name, setName] = useState(project.name);
  const [batch, setBatch] = useState<number[]>([]);
  const [imgType, setImgType] = useState<"image/png" | "image/jpeg">("image/png");
  const [running, setRunning] = useState(false);
  const [encoding, setEncoding] = useState(false);
  const [prog, setProg] = useState<ExportProgress | null>(null);
  const [label, setLabel] = useState("");
  const cancel = useRef({ value: false });
  const holder = useRef<HTMLDivElement>(null);

  const dur = projectDuration(project);
  const aspect = project.width / project.height;
  const dims = (h: number) => (custom ? { w: even(cw), h: even(cw / aspect) } : { w: even(h * aspect), h: even(h) });
  const d0 = dims(height);
  const start = range === "all" ? 0 : range === "inout" ? (inPoint ?? 0) : rs;
  const end = range === "all" ? dur : range === "inout" ? (outPoint ?? dur) : Math.min(re, dur);
  const len = Math.max(0, end - start);
  const vbps = quality === "custom" ? mbps * 1e6 : Math.round(d0.w * d0.h * fps * QUALITY[quality]);
  const estimate = mode === "image" ? 0 : ((mode === "video" ? vbps : 0) + abps * 1000) * len / 8;
  const fmt = vf.find((f) => f.id === fmtId) ?? vf[0];
  const afmt = af.find((f) => f.id === afmtId) ?? af[0];

  const toggleBatch = (h: number) => setBatch((b) => (b.includes(h) ? b.filter((x) => x !== h) : [...b, h]));

  const start_ = async () => {
    if (!exportSupported()) return A.toast("Este navegador não suporta captura de canvas / MediaRecorder.", "error");
    if (mode !== "image" && len <= 0.05) return A.toast("Nada para exportar: a Timeline está vazia ou o intervalo é inválido.", "error");
    if (mode === "image" && project.clips.length === 0) return A.toast("A Timeline está vazia.", "error");
    const list = batch.length > 0 && !custom ? [...batch].sort((a, b) => a - b) : [height];
    setRunning(true);
    cancel.current = { value: false };
    try {
      for (let i = 0; i < list.length; i++) {
        const h = list[i];
        const d = dims(h);
        const suffix = list.length > 1 || batch.length ? `_${d.h}p` : "";
        const fnameBase = (name || "video").replace(/[\\/:*?"<>|]/g, "_") + suffix;
        setLabel(list.length > 1 ? `Item ${i + 1} de ${list.length} (${d.h}p)` : "");
        if (mode === "image") {
          const blob = await exportFrame(d.w, d.h, imgType);
          downloadBlob(blob, `${fnameBase}_quadro.${imgType === "image/png" ? "png" : "jpg"}`);
          continue;
        }
        const f = mode === "video" ? fmt : afmt;
        const vb = quality === "custom" ? mbps * 1e6 : Math.round(d.w * d.h * fps * QUALITY[quality]);
        setProg({ progress: 0, elapsed: 0, bytes: 0, estimated: 0 });
        const blob = await runExport({
          mode,
          format: f,
          width: d.w,
          height: d.h,
          fps,
          vbps: vb,
          abps: abps * 1000,
          start,
          end,
          onProgress: setProg,
          mount: (c) => {
            const h = holder.current;
            if (!h) return;
            h.replaceChildren();
            if (c) {
              c.style.width = "100%";
              c.style.height = "100%";
              c.style.objectFit = "contain";
              h.appendChild(c);
            }
          },
          cancel: cancel.current,
        });
        if (isDesktop()) {
          setLabel("Enviando o vídeo ao FFmpeg…");
          setEncoding(false);
          const output = await transcodeRecording(
            blob,
            {
              mode,
              format: f.ext,
              suggestedName: `${fnameBase}.${f.ext}`,
              width: d.w,
              height: d.h,
              fps,
              bitrate: vb,
              audioBitrate: abps,
            },
            (p, isEncoding) => {
              setEncoding(isEncoding);
              setLabel(isEncoding ? "Codificando com FFmpeg…" : "Enviando dados para o FFmpeg…");
              setProg({ progress: p, elapsed: 0, bytes: Math.round(blob.size * p), estimated: blob.size });
            },
            () => cancel.current.value,
          );
          if (output) A.toast(`Arquivo exportado pelo FFmpeg: ${output}`, "ok");
          else A.toast("Exportação cancelada na janela de salvamento.", "info");
        } else {
          downloadBlob(blob, `${fnameBase}.${f.ext}`);
          A.toast(`Arquivo gerado: ${fnameBase}.${f.ext} (${fmtBytes(blob.size)})`, "ok");
        }
      }
    } catch (e) {
      A.toast((e as Error).message, (e as Error).message.includes("cancelada") ? "info" : "error");
    } finally {
      setRunning(false);
      setEncoding(false);
      setProg(null);
      setLabel("");
    }
  };

  const noVideoFormats = vf.length === 0;

  return (
    <Modal title="Exportar" onClose={() => (running ? A.toast("Cancele a exportação antes de fechar.") : onClose())} width={920}>
      <div className="grid gap-0 md:grid-cols-[1fr_340px]">
        <div className="space-y-3 border-r border-line p-4">
          <div className="flex gap-1">
            {(
              [
                ["video", "Vídeo"],
                ["audio", "Somente áudio"],
                ["image", "Imagem (quadro atual)"],
              ] as const
            ).map(([k, l]) => (
              <Btn key={k} variant="solid" active={mode === k} onClick={() => setMode(k)} disabled={running}>
                {l}
              </Btn>
            ))}
          </div>

          <Row label="Presets">
            <Select
              value=""
              onChange={(v) => {
                const p = PRESETS.find((x) => x.name === v);
                if (!p) return;
                setHeight(p.h);
                setFps(p.fps);
                setQuality(p.q);
                setAbps(p.ab);
                setCustom(false);
              }}
              options={[{ value: "", label: "Escolher preset…" }, ...PRESETS.map((p) => ({ value: p.name, label: p.name }))]}
              className="flex-1"
            />
          </Row>
          <Row label="Nome do arquivo">
            <TextField value={name} onChange={setName} className="flex-1" />
          </Row>

          {mode === "video" && (
            <Row label="Formato / codec">
              {noVideoFormats ? (
                <span className="text-[12px] text-bad">Nenhum codec de vídeo suportado pelo navegador.</span>
              ) : (
                <Select value={fmtId} onChange={setFmtId} options={vf.map((f) => ({ value: f.id, label: f.label }))} className="flex-1" />
              )}
            </Row>
          )}
          {mode === "audio" && (
            <Row label="Formato / codec">
              <Select value={afmtId} onChange={setAfmtId} options={af.map((f) => ({ value: f.id, label: f.label }))} className="flex-1" />
            </Row>
          )}

          {mode !== "audio" && (
            <>
              <Row label="Resolução">
                <Select value={custom ? 0 : height} onChange={(v) => (v === 0 ? setCustom(true) : (setCustom(false), setHeight(v)))} options={[...HEIGHTS.map((h) => ({ value: h.v, label: h.l })), { value: 0, label: "Personalizada" }]} />
                {custom ? (
                  <>
                    <NumField value={cw} step={2} min={64} max={7680} onChange={setCw} className="w-20" />
                    <span className="text-[11px] text-mut">× {even(cw / aspect)} (proporção do projeto)</span>
                  </>
                ) : (
                  <span className="text-[11px] text-mut">
                    {d0.w}×{d0.h}
                  </span>
                )}
              </Row>
              {mode === "video" && (
                <>
                  <Row label="Taxa de quadros">
                    <Select value={FPS.includes(fps) ? fps : -1} onChange={(v) => v > 0 && setFps(v)} options={[...FPS.map((f) => ({ value: f, label: `${f} FPS` })), { value: -1, label: "Personalizado" }]} />
                    <NumField value={fps} step={1} min={1} max={240} onChange={(v) => setFps(Math.max(1, Math.round(v)))} className="w-16" />
                  </Row>
                  <Row label="Qualidade">
                    <Select
                      value={quality}
                      onChange={setQuality}
                      options={[
                        { value: "low", label: "Baixa" },
                        { value: "mid", label: "Média" },
                        { value: "high", label: "Alta" },
                        { value: "max", label: "Máxima" },
                        { value: "custom", label: "Bitrate manual" },
                      ]}
                    />
                    {quality === "custom" ? <NumField value={mbps} step={0.5} min={0.2} max={200} onChange={setMbps} className="w-16" /> : <span className="text-[11px] text-mut">≈ {(vbps / 1e6).toFixed(1)} Mbps</span>}
                    {quality === "custom" && <span className="text-[11px] text-mut">Mbps</span>}
                  </Row>
                </>
              )}
              {mode === "image" && (
                <Row label="Formato">
                  <Select value={imgType} onChange={setImgType} options={[{ value: "image/png", label: "PNG" }, { value: "image/jpeg", label: "JPEG" }]} />
                  <span className="text-[11px] text-mut">Exporta o quadro na posição do cursor.</span>
                </Row>
              )}
            </>
          )}
          {mode !== "image" && (
            <Row label="Áudio (kbps)">
              <Select value={abps} onChange={setAbps} options={[64, 96, 128, 192, 256, 320].map((v) => ({ value: v, label: `${v} kbps` }))} />
              <span className="text-[11px] text-mut">48 kHz estéreo</span>
            </Row>
          )}
          {mode !== "image" && (
            <Row label="Trecho">
              <Select
                value={range}
                onChange={setRange}
                options={[
                  { value: "all", label: "Projeto inteiro" },
                  { value: "inout", label: "Entre os pontos I / O" },
                  { value: "custom", label: "Intervalo personalizado" },
                ]}
              />
              {range === "custom" && (
                <>
                  <NumField value={rs} step={0.5} min={0} onChange={setRs} className="w-16" />
                  <span className="text-[11px] text-mut">até</span>
                  <NumField value={re} step={0.5} min={0} onChange={setRe} className="w-16" />
                </>
              )}
            </Row>
          )}

          {!custom && (
            <div>
              <div className="mb-1 text-[11px] text-mut">Exportação em lote (opcional): gera um arquivo para cada resolução marcada</div>
              <div className="flex flex-wrap gap-x-3">
                {HEIGHTS.map((h) => (
                  <Check key={h.v} label={h.l.split(" ")[0]} checked={batch.includes(h.v)} onChange={() => toggleBatch(h.v)} />
                ))}
              </div>
            </div>
          )}

          <div className="rounded-lg border border-line bg-bg2 p-3 text-[12px]">
            {mode === "image" ? (
              <>Imagem {d0.w}×{d0.h}</>
            ) : (
              <>
                Duração: <b>{fmtShort(len)}</b> · Tamanho estimado: <b>{fmtBytes(estimate * Math.max(1, batch.length && !custom ? batch.length : 1))}</b>
              </>
            )}
          </div>
          <p className="text-[10.5px] leading-snug text-mut">
            A Timeline compõe a imagem e o áudio pelo motor de pré-visualização. No aplicativo Windows, o Rust transfere a gravação em blocos e o FFmpeg faz a codificação final no formato escolhido. Mantenha o Gula Cut aberto até o término.
          </p>
        </div>

        <div className="flex flex-col gap-3 p-4">
          <div className="checker relative aspect-video w-full overflow-hidden rounded-lg border border-line bg-black">
            <div ref={holder} className="absolute inset-0" />
            {!running && <div className="absolute inset-0 flex items-center justify-center text-[12px] text-mut">A prévia da renderização aparece aqui</div>}
          </div>
          {running && prog && mode !== "image" && (
            <div className="space-y-1.5 text-[12px]">
              {label && <div className="text-mut">{label}</div>}
              <div className="h-2 overflow-hidden rounded bg-bg3">
                <div className="h-full bg-acc transition-all" style={{ width: `${prog.progress * 100}%` }} />
              </div>
              <div className="flex justify-between text-mut">
                <span>{(prog.progress * 100).toFixed(0)}%</span>
                <span>Decorrido {fmtShort(prog.elapsed)}</span>
                <span>
                  {fmtBytes(prog.bytes)} / ~{fmtBytes(prog.estimated)}
                </span>
              </div>
            </div>
          )}
          <div className="mt-auto flex gap-2">
            {running ? (
              <Btn variant="danger" className="flex-1 py-2" disabled={encoding} onClick={() => (cancel.current.value = true)}>
                <X size={15} /> {encoding ? "Codificando…" : "Cancelar"}
              </Btn>
            ) : (
              <Btn variant="primary" className="flex-1 py-2 text-[13px]" onClick={start_} disabled={mode === "video" && noVideoFormats}>
                <Download size={15} /> {mode === "image" ? "Exportar imagem" : "Iniciar exportação"}
              </Btn>
            )}
            {running && <Loader2 className="animate-spin self-center text-acc" size={18} />}
          </div>
        </div>
      </div>
    </Modal>
  );
}
