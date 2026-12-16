import type { MediaKind } from "../types";

const VIDEO_EXT = ["mp4", "mov", "avi", "mkv", "webm", "m4v", "ogv", "mpg", "mpeg", "wmv", "flv", "3gp"];
const AUDIO_EXT = ["mp3", "wav", "aac", "m4a", "ogg", "oga", "flac", "opus", "wma"];
const IMAGE_EXT = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif"];

export const ext = (name: string) => (name.split(".").pop() || "").toLowerCase();

export function kindOf(file: File): MediaKind | null {
  const e = ext(file.name);
  if (file.type.startsWith("video/") || VIDEO_EXT.includes(e)) return "video";
  if (file.type.startsWith("audio/") || AUDIO_EXT.includes(e)) return "audio";
  if (file.type.startsWith("image/") || IMAGE_EXT.includes(e)) return "image";
  return null;
}

export const ACCEPT =
  "video/*,audio/*,image/*,.mkv,.mov,.avi,.srt,.vtt,.cube,.mp4,.webm,.mp3,.wav,.aac,.png,.jpg,.jpeg,.gif";

function waitEvent(el: HTMLMediaElement | HTMLImageElement, ok: string, timeout = 15000): Promise<void> {
  return new Promise((resolve, reject) => {
    const to = setTimeout(() => {
      cleanup();
      reject(new Error("tempo esgotado"));
    }, timeout);
    const onOk = () => {
      cleanup();
      resolve();
    };
    const onErr = () => {
      cleanup();
      reject(new Error("erro de decodificação"));
    };
    const cleanup = () => {
      clearTimeout(to);
      el.removeEventListener(ok, onOk);
      el.removeEventListener("error", onErr);
    };
    el.addEventListener(ok, onOk);
    el.addEventListener("error", onErr);
  });
}

/** WebM files written by MediaRecorder report an infinite duration; seeking far forces the browser to compute it. */
async function resolveDuration(el: HTMLMediaElement): Promise<number> {
  if (isFinite(el.duration) && el.duration > 0) return el.duration;
  try {
    const p = waitEvent(el, "durationchange", 4000).catch(() => undefined);
    el.currentTime = 1e101;
    await p;
    if (!isFinite(el.duration)) await waitEvent(el, "timeupdate", 4000).catch(() => undefined);
  } catch {
    /* ignore */
  }
  const d = isFinite(el.duration) ? el.duration : 0;
  el.currentTime = 0;
  return d;
}

export async function seekTo(el: HTMLVideoElement, t: number) {
  if (Math.abs(el.currentTime - t) < 0.001 && el.readyState >= 2) return;
  const p = waitEvent(el, "seeked", 4000).catch(() => undefined);
  el.currentTime = t;
  await p;
}

function thumbOf(src: CanvasImageSource, w: number, h: number): string {
  const c = document.createElement("canvas");
  const tw = 160;
  const th = Math.max(1, Math.round((tw * h) / Math.max(1, w)));
  c.width = tw;
  c.height = th;
  c.getContext("2d")!.drawImage(src, 0, 0, tw, th);
  return c.toDataURL("image/jpeg", 0.65);
}

export interface Probe {
  kind: MediaKind;
  url: string;
  duration: number;
  width: number;
  height: number;
  thumb?: string;
}

export async function probe(file: File): Promise<Probe> {
  const kind = kindOf(file);
  if (!kind) throw new Error(`Formato não reconhecido: ${file.name}`);
  const url = URL.createObjectURL(file);
  try {
    if (kind === "video") {
      const v = document.createElement("video");
      v.preload = "auto";
      v.muted = true;
      v.src = url;
      await waitEvent(v, "loadeddata");
      const dur = await resolveDuration(v);
      await seekTo(v, Math.min(1, dur / 3));
      const thumb = thumbOf(v, v.videoWidth, v.videoHeight);
      const r = { kind, url, duration: dur, width: v.videoWidth, height: v.videoHeight, thumb };
      v.removeAttribute("src");
      v.load();
      return r;
    }
    if (kind === "image") {
      const img = new Image();
      img.src = url;
      await waitEvent(img, "load");
      return { kind, url, duration: 5, width: img.naturalWidth, height: img.naturalHeight, thumb: thumbOf(img, img.naturalWidth, img.naturalHeight) };
    }
    const a = document.createElement("audio");
    a.preload = "metadata";
    a.src = url;
    await waitEvent(a, "loadedmetadata");
    return { kind, url, duration: await resolveDuration(a), width: 0, height: 0 };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw new Error(
      `Não foi possível ler "${file.name}": ${(e as Error).message}. O codec pode não ser suportado pelo navegador.`,
    );
  }
}

export const PEAK_RATE = 50;

export async function decodePeaks(file: File): Promise<Float32Array | undefined> {
  if (file.size > 700 * 1024 * 1024) return undefined;
  try {
    const ctx = new OfflineAudioContext(1, 1, 44100);
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    const bins = Math.max(1, Math.ceil(buf.duration * PEAK_RATE));
    const out = new Float32Array(bins);
    const per = buf.sampleRate / PEAK_RATE;
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const d = buf.getChannelData(ch);
      for (let b = 0; b < bins; b++) {
        const s = Math.floor(b * per);
        const e = Math.min(d.length, Math.floor((b + 1) * per));
        let m = out[b];
        for (let i = s; i < e; i += 2) {
          const v = Math.abs(d[i]);
          if (v > m) m = v;
        }
        out[b] = m;
      }
    }
    return out;
  } catch {
    return undefined;
  }
}

export function peakGain(peaks: Float32Array, from: number, to: number, targetDb = -1): number {
  const s = Math.max(0, Math.floor(from * PEAK_RATE));
  const e = Math.min(peaks.length, Math.ceil(to * PEAK_RATE));
  let m = 0;
  for (let i = s; i < e; i++) if (peaks[i] > m) m = peaks[i];
  if (m < 1e-4) return 1;
  return Math.pow(10, targetDb / 20) / m;
}

/** Ranges (media time) that stay below the threshold for at least minDur seconds. */
export function silenceRanges(peaks: Float32Array, from: number, to: number, thresholdDb: number, minDur: number): [number, number][] {
  const th = Math.pow(10, thresholdDb / 20);
  const s = Math.max(0, Math.floor(from * PEAK_RATE));
  const e = Math.min(peaks.length, Math.ceil(to * PEAK_RATE));
  const res: [number, number][] = [];
  let start = -1;
  for (let i = s; i <= e; i++) {
    const quiet = i < e && peaks[i] < th;
    if (quiet && start < 0) start = i;
    if (!quiet && start >= 0) {
      const a = start / PEAK_RATE;
      const b = i / PEAK_RATE;
      if (b - a >= minDur) res.push([Math.max(from, a), Math.min(to, b)]);
      start = -1;
    }
  }
  return res;
}

export async function detectScenes(
  url: string,
  from: number,
  to: number,
  threshold: number,
  onProgress?: (p: number) => void,
): Promise<number[]> {
  const v = document.createElement("video");
  v.muted = true;
  v.preload = "auto";
  v.src = url;
  await waitEvent(v, "loadeddata");
  const c = document.createElement("canvas");
  c.width = 48;
  c.height = 27;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  const step = Math.max(0.2, (to - from) / 500);
  let prev: Uint8ClampedArray | null = null;
  const cuts: number[] = [];
  for (let t = from; t < to; t += step) {
    await seekTo(v, t);
    x.drawImage(v, 0, 0, 48, 27);
    const d = x.getImageData(0, 0, 48, 27).data;
    if (prev) {
      let diff = 0;
      for (let i = 0; i < d.length; i += 4) diff += Math.abs(d[i] - prev[i]) + Math.abs(d[i + 1] - prev[i + 1]) + Math.abs(d[i + 2] - prev[i + 2]);
      diff /= (d.length / 4) * 3 * 255;
      if (diff > threshold) cuts.push(t);
    }
    prev = d;
    onProgress?.((t - from) / Math.max(0.01, to - from));
  }
  v.removeAttribute("src");
  v.load();
  return cuts;
}
