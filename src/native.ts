function tauriCore() {
  return typeof window !== "undefined" ? window.__TAURI__?.core : undefined;
}

export const isDesktop = () => typeof tauriCore()?.invoke === "function";

export function nativeAssetUrl(path?: string): string | undefined {
  if (!path || !isDesktop()) return undefined;
  return tauriCore()!.convertFileSrc(path);
}

function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const core = tauriCore();
  if (!core) return Promise.reject(new Error("Esta função está disponível no aplicativo desktop Gula Cut."));
  return core.invoke<T>(command, args);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

export async function persistImportedMedia(file: File): Promise<string | undefined> {
  if (!isDesktop()) return undefined;
  const importId = await invoke<string>("begin_media_import");
  const chunkSize = 1024 * 1024;
  try {
    for (let offset = 0; offset < file.size; offset += chunkSize) {
      const bytes = new Uint8Array(await file.slice(offset, Math.min(offset + chunkSize, file.size)).arrayBuffer());
      await invoke("append_media_import_chunk", { importId, chunkBase64: bytesToBase64(bytes) });
    }
    return await invoke<string>("finish_media_import", { importId, fileName: file.name });
  } catch (error) {
    await invoke("cancel_media_import", { importId }).catch(() => undefined);
    throw error;
  }
}

export interface NativeProbeMetadata {
  duration: number;
  width: number;
  height: number;
  hasVideo: boolean;
  hasAudio: boolean;
}

export async function probeNativeMedia(path: string): Promise<NativeProbeMetadata> {
  return invoke<NativeProbeMetadata>("probe_media", { mediaPath: path });
}

export async function savePortableProject(projectJson: string, suggestedName: string, targetPath?: string): Promise<string | null> {
  return invoke<string | null>("save_project_bundle", { projectJson, suggestedName, targetPath: targetPath ?? null });
}

export interface OpenedPortableProject {
  json: string;
  path: string;
}

export async function openPortableProject(): Promise<OpenedPortableProject | null> {
  return invoke<OpenedPortableProject | null>("open_project_bundle");
}

export interface NativeExportOptions {
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  audioBitrate: number;
  mode: "video" | "audio";
  format: string;
  suggestedName: string;
}

export async function transcodeRecording(
  recording: Blob,
  options: NativeExportOptions,
  onProgress: (progress: number, encoding: boolean) => void,
  isCancelled: () => boolean,
): Promise<string | null> {
  const uploadId = await invoke<string>("begin_export_upload");
  const chunkSize = 1024 * 1024;
  try {
    for (let offset = 0; offset < recording.size; offset += chunkSize) {
      if (isCancelled()) throw new Error("Exportação cancelada.");
      const bytes = new Uint8Array(await recording.slice(offset, Math.min(offset + chunkSize, recording.size)).arrayBuffer());
      await invoke("append_export_upload", { uploadId, chunkBase64: bytesToBase64(bytes) });
      onProgress(Math.min(0.85, (offset + bytes.length) / Math.max(1, recording.size) * 0.85), false);
    }
    if (isCancelled()) throw new Error("Exportação cancelada.");
    onProgress(0.9, true);
    return await invoke<string | null>("finish_export_upload", { uploadId, options, suggestedName: options.suggestedName });
  } catch (error) {
    await invoke("cancel_export_upload", { uploadId }).catch(() => undefined);
    throw error;
  }
}

export async function getFfmpegStatus(): Promise<string> {
  return invoke<string>("ffmpeg_status");
}
