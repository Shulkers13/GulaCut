import { engine } from "./engine";
import { getState, setState } from "../store";

export interface Format {
  id: string;
  label: string;
  mime: string;
  ext: string;
  vcodec: string;
  acodec: string;
}

const CANDIDATES: Format[] = [
  { id: "webm-vp9", label: "WebM · VP9 + Opus", mime: "video/webm;codecs=vp9,opus", ext: "webm", vcodec: "VP9", acodec: "Opus" },
  { id: "webm-vp8", label: "WebM · VP8 + Opus", mime: "video/webm;codecs=vp8,opus", ext: "webm", vcodec: "VP8", acodec: "Opus" },
  { id: "webm-av1", label: "WebM · AV1 + Opus", mime: "video/webm;codecs=av01,opus", ext: "webm", vcodec: "AV1", acodec: "Opus" },
  { id: "webm-h264", label: "WebM · H.264 + Opus", mime: "video/webm;codecs=h264,opus", ext: "webm", vcodec: "H.264", acodec: "Opus" },
  { id: "mp4-h264", label: "MP4 · H.264 + AAC", mime: "video/mp4;codecs=avc1.640028,mp4a.40.2", ext: "mp4", vcodec: "H.264", acodec: "AAC" },
  { id: "mp4-h264b", label: "MP4 · H.264 (alt.) + AAC", mime: "video/mp4;codecs=avc1,mp4a.40.2", ext: "mp4", vcodec: "H.264", acodec: "AAC" },
  { id: "mp4-any", label: "MP4 · padrão do navegador", mime: "video/mp4", ext: "mp4", vcodec: "Auto", acodec: "Auto" },
];

const AUDIO_CANDS: Format[] = [
  { id: "a-opus", label: "WebM · Opus", mime: "audio/webm;codecs=opus", ext: "webm", vcodec: "-", acodec: "Opus" },
  { id: "a-ogg", label: "Ogg · Opus", mime: "audio/ogg;codecs=opus", ext: "ogg", vcodec: "-", acodec: "Opus" },
  { id: "a-aac", label: "MP4 (M4A) · AAC", mime: "audio/mp4;codecs=mp4a.40.2", ext: "m4a", vcodec: "-", acodec: "AAC" },
];

const ok = (m: string) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m);
export const videoFormats = () => CANDIDATES.filter((f) => ok(f.mime));
export const audioFormats = () => AUDIO_CANDS.filter((f) => ok(f.mime));
export const exportSupported = () => typeof MediaRecorder !== "undefined" && typeof HTMLCanvasElement.prototype.captureStream === "function";

export interface ExportProgress {
  progress: number;
  elapsed: number;
  bytes: number;
  estimated: number;
}

export interface ExportJob {
  mode: "video" | "audio";
  format: Format;
  width: number;
  height: number;
  fps: number;
  vbps: number;
  abps: number;
  start: number;
  end: number;
  onProgress: (p: ExportProgress) => void;
  mount?: (c: HTMLCanvasElement | null) => void;
  cancel: { value: boolean };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runExport(job: ExportJob): Promise<Blob> {
  const s = getState();
  engine.pause();
  const prevTarget = engine.getTarget();
  const prev = { playhead: s.playhead, inPoint: s.inPoint, outPoint: s.outPoint, loop: s.loop };
  setState({ inPoint: null, outPoint: null, loop: false });
  const canvas = document.createElement("canvas");
  canvas.width = job.width;
  canvas.height = job.height;
  const chunks: Blob[] = [];
  let bytes = 0;
  const t0 = performance.now();
  let rec: MediaRecorder | null = null;
  try {
    engine.setTarget(canvas, true);
    job.mount?.(canvas);
    engine.setMonitor(false);
    engine.seek(job.start);
    await sleep(500); // allow media elements to seek and decode first frames
    engine.markDirty();
    await sleep(100);

    const tracks: MediaStreamTrack[] = [];
    if (job.mode === "video") tracks.push(...canvas.captureStream(job.fps).getVideoTracks());
    tracks.push(...engine.audioStream().getAudioTracks());
    const stream = new MediaStream(tracks);
    rec = new MediaRecorder(stream, {
      mimeType: job.format.mime,
      videoBitsPerSecond: job.mode === "video" ? job.vbps : undefined,
      audioBitsPerSecond: job.abps,
    });
    rec.ondataavailable = (e) => {
      if (e.data.size) {
        chunks.push(e.data);
        bytes += e.data.size;
      }
    };
    const stopped = new Promise<void>((res) => (rec!.onstop = () => res()));
    rec.start(250);

    const dur = Math.max(0.01, job.end - job.start);
    const ended = new Promise<void>((res) => {
      engine.onStop = () => res();
    });
    engine.stopAt = job.end;
    await engine.play();
    const timer = setInterval(() => {
      const p = Math.min(1, Math.max(0, (getState().playhead - job.start) / dur));
      const elapsed = (performance.now() - t0) / 1000;
      job.onProgress({ progress: p, elapsed, bytes, estimated: p > 0.02 ? bytes / p : (job.vbps + job.abps) * dur / 8 });
      if (job.cancel.value) {
        engine.stopAt = null;
        engine.onStop = null;
        engine.pause();
        clearInterval(timer);
        rec?.state !== "inactive" && rec?.stop();
      }
    }, 200);
    await Promise.race([ended, stopped]);
    clearInterval(timer);
    if (job.cancel.value) throw new Error("Exportação cancelada.");
    await sleep(300);
    if (rec.state !== "inactive") rec.stop();
    await stopped;
    job.onProgress({ progress: 1, elapsed: (performance.now() - t0) / 1000, bytes, estimated: bytes });
    return new Blob(chunks, { type: job.format.mime.split(";")[0] });
  } finally {
    engine.stopAt = null;
    engine.onStop = null;
    engine.pause();
    if (rec && rec.state !== "inactive") rec.stop();
    engine.setMonitor(true);
    job.mount?.(null);
    engine.setTarget(prevTarget, false);
    setState({ inPoint: prev.inPoint, outPoint: prev.outPoint, loop: prev.loop });
    engine.seek(prev.playhead);
  }
}

export async function exportFrame(width: number, height: number, type: "image/png" | "image/jpeg", t = getState().playhead): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  engine.draw(t, c);
  const b = await new Promise<Blob | null>((r) => c.toBlob(r, type, 0.95));
  if (!b) throw new Error("Falha ao gerar a imagem.");
  return b;
}
