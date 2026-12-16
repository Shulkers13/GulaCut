import type {
  Clip,
  ClipType,
  ColorParams,
  EffectInst,
  Keyframe,
  KfProp,
  MediaItem,
  Project,
  ShapeKind,
  Track,
  TrackKind,
  Transition,
} from "./types";
import { DEFAULT_LAYOUT, getState, setState, type Layout, type LeftTab, type RightTab } from "./store";
import { newClip, newProject, newTrack, projectDuration } from "./lib/defaults";
import { clamp, downloadBlob, naturalSort, uid } from "./lib/util";
import { effectDef } from "./engine/catalog";
import { engine } from "./engine/engine";
import { decodePeaks, detectScenes, kindOf, peakGain, probe, silenceRanges } from "./engine/media";
import { analyseFrame, parseCube } from "./engine/grade";
import { parseSubs, toSrt } from "./lib/srt";
import { defaultText, defaultShape } from "./lib/defaults";
import { isDesktop, nativeAssetUrl, persistImportedMedia, savePortableProject, openPortableProject, probeNativeMedia } from "./native";

// ---------------------------------------------------------------- feedback
export function toast(msg: string, kind: "info" | "error" | "ok" = "info") {
  const id = Date.now() + Math.random();
  setState({ toast: { msg, kind, id } });
  setTimeout(() => {
    if (getState().toast?.id === id) setState({ toast: null });
  }, kind === "error" ? 6000 : 3500);
}

export const openDialog = (d: ReturnType<typeof getState>["dialog"]) => setState({ dialog: d });

// ---------------------------------------------------------------- history
export function edit(label: string, fn: (p: Project) => Project, key?: string) {
  const s = getState();
  const np = fn(s.project);
  if (np === s.project) return;
  const now = Date.now();
  if (key && key === s.lastKey && (key.startsWith("g:") || now - s.lastTime < 900)) {
    setState({ project: np, lastTime: now, future: [], dirty: true });
  } else {
    setState({
      past: [...s.past.slice(-199), { label, project: s.project }],
      future: [],
      project: np,
      lastKey: key ?? "",
      lastTime: now,
      dirty: true,
    });
  }
}

export function undo() {
  const s = getState();
  const e = s.past[s.past.length - 1];
  if (!e) return;
  setState({
    past: s.past.slice(0, -1),
    future: [{ label: e.label, project: s.project }, ...s.future],
    project: e.project,
    lastKey: "",
    dirty: true,
    selection: s.selection.filter((id) => e.project.clips.some((c) => c.id === id)),
  });
}

export function redo() {
  const s = getState();
  const e = s.future[0];
  if (!e) return;
  setState({
    future: s.future.slice(1),
    past: [...s.past, { label: e.label, project: s.project }],
    project: e.project,
    lastKey: "",
    dirty: true,
  });
}

export function jumpHistory(pastIndex: number) {
  let n = getState().past.length - pastIndex;
  while (n-- > 0) undo();
}

// ---------------------------------------------------------------- helpers
export const getClip = (id: string) => getState().project.clips.find((c) => c.id === id);
export const getMedia = (id?: string) => (id ? getState().media.find((m) => m.id === id) : undefined);
const trackLocked = (p: Project, id: string) => !!p.tracks.find((t) => t.id === id)?.locked;
const compatible = (type: ClipType, kind: TrackKind) => (type === "audio" ? kind === "audio" : kind !== "audio");

const cloneClip = (c: Clip): Clip => structuredClone(c);

export function patchClips(
  ids: string[],
  patch: Partial<Clip> | ((c: Clip) => Partial<Clip>),
  label: string,
  key?: string,
) {
  edit(
    label,
    (p) => ({
      ...p,
      clips: p.clips.map((c) => (ids.includes(c.id) ? { ...c, ...(typeof patch === "function" ? patch(c) : patch) } : c)),
    }),
    key,
  );
}

export const patchSel = (patch: Partial<Clip> | ((c: Clip) => Partial<Clip>), label: string, key?: string) =>
  patchClips(getState().selection, patch, label, key ?? `${label}:${getState().selection.join()}`);

export function patchColor(ids: string[], patch: Partial<ColorParams>, key: string) {
  patchClips(ids, (c) => ({ color: { ...c.color, ...patch } }), "Correção de cor", key);
}

// ---------------------------------------------------------------- selection
export function selectClip(id: string | null, additive = false) {
  const s = getState();
  if (!id) return setState({ selection: [] });
  const clip = s.project.clips.find((c) => c.id === id);
  if (!clip) return;
  const ids = clip.group ? s.project.clips.filter((c) => c.group === clip.group).map((c) => c.id) : [id];
  if (additive) {
    const all = ids.every((i) => s.selection.includes(i));
    setState({ selection: all ? s.selection.filter((i) => !ids.includes(i)) : [...new Set([...s.selection, ...ids])] });
  } else setState({ selection: ids });
}
export const selectAll = () => setState({ selection: getState().project.clips.map((c) => c.id) });

// ---------------------------------------------------------------- placement
function placeOnTrack(p: Project, kind: "video" | "audio", start: number, dur: number): { project: Project; trackId: string } {
  const cands = p.tracks.filter((t) => t.kind === kind && !t.locked);
  const ordered = kind === "audio" ? cands : [...cands].reverse();
  const free = ordered.find(
    (t) => !p.clips.some((c) => c.trackId === t.id && c.start < start + dur - 1e-6 && c.start + c.duration > start + 1e-6),
  );
  if (free) return { project: p, trackId: free.id };
  const nt = newTrack(kind, kind === "video" ? `Vídeo ${p.tracks.filter((t) => t.kind === "video").length + 1}` : `Áudio ${p.tracks.filter((t) => t.kind === "audio").length + 1}`);
  const tracks = [...p.tracks];
  if (kind === "video") {
    const i = tracks.findIndex((t) => t.kind === "video");
    tracks.splice(i < 0 ? 0 : i, 0, nt);
  } else tracks.push(nt);
  return { project: { ...p, tracks }, trackId: nt.id };
}

export function addMediaClip(mediaId: string, opts: { time?: number; trackId?: string } = {}) {
  const s = getState();
  const m = s.media.find((x) => x.id === mediaId);
  if (!m) return;
  if (m.missing || !m.url) return toast(`A mídia "${m.name}" está ausente. Use "Substituir mídia" para reconectar o arquivo.`, "error");
  const dur = m.kind === "image" ? 5 : Math.max(0.1, m.duration);
  const start = Math.max(0, opts.time ?? s.playhead);
  const clip = newClip({ trackId: "", type: m.kind, mediaId: m.id, label: m.name, start, duration: dur });
  edit(`Adicionar ${m.name}`, (p) => {
    let trackId = opts.trackId;
    const target = trackId ? p.tracks.find((t) => t.id === trackId) : undefined;
    if (target && (target.locked || !compatible(clip.type, target.kind))) trackId = undefined;
    if (!trackId) {
      const r = placeOnTrack(p, m.kind === "audio" ? "audio" : "video", start, dur);
      p = r.project;
      trackId = r.trackId;
    }
    clip.trackId = trackId;
    return { ...p, clips: [...p.clips, clip] };
  });
  setState({ selection: [clip.id] });
}

function textTrack(p: Project): { project: Project; trackId: string } {
  const t = p.tracks.find((x) => x.kind === "text" && !x.locked);
  if (t) return { project: p, trackId: t.id };
  const nt = newTrack("text", `Texto ${p.tracks.filter((x) => x.kind === "text").length + 1}`);
  return { project: { ...p, tracks: [nt, ...p.tracks] }, trackId: nt.id };
}

export type TextTemplate = "title" | "subtitle" | "lower" | "credits" | "plain" | "caption";

export function addText(tpl: TextTemplate = "plain", content?: string) {
  const s = getState();
  const k = s.project.height / 1080;
  const tx = defaultText();
  const clip = newClip({ trackId: "", type: "text", start: s.playhead, duration: 4, label: "Texto" });
  clip.text = tx;
  switch (tpl) {
    case "title":
      tx.content = content ?? "TÍTULO";
      tx.size = 150 * k;
      tx.strokeWidth = 0;
      clip.label = "Título";
      clip.transIn = { type: "zoom", duration: 0.6, dir: "left", intensity: 0.6 };
      clip.transOut = { type: "fade", duration: 0.5, dir: "left", intensity: 1 };
      break;
    case "subtitle":
    case "caption":
      tx.content = content ?? "Legenda de exemplo";
      tx.size = 56 * k;
      tx.bgOpacity = 0.55;
      tx.shadow = false;
      tx.bold = false;
      tx.subtitle = tpl === "caption";
      clip.y = s.project.height * 0.38;
      clip.label = tpl === "caption" ? "Legenda" : "Subtítulo";
      break;
    case "lower":
      tx.content = content ?? "Nome Sobrenome\nCargo ou descrição";
      tx.size = 54 * k;
      tx.align = "left";
      tx.bgOpacity = 0.7;
      tx.bgColor = "#4f2bd6";
      tx.shadow = false;
      clip.x = -s.project.width * 0.18;
      clip.y = s.project.height * 0.3;
      clip.label = "Terço inferior";
      clip.transIn = { type: "slide", duration: 0.5, dir: "right", intensity: 0.5 };
      clip.transOut = { type: "fade", duration: 0.4, dir: "left", intensity: 1 };
      break;
    case "credits":
      tx.content = content ?? "DIREÇÃO\nNome Sobrenome\n\nEDIÇÃO\nNome Sobrenome\n\nMÚSICA\nNome do Artista";
      tx.size = 52 * k;
      tx.bold = false;
      clip.duration = 8;
      clip.label = "Créditos";
      clip.kf = {
        y: [
          { t: 0, v: s.project.height * 0.9, ease: "linear" },
          { t: 8, v: -s.project.height * 0.9, ease: "linear" },
        ],
      };
      break;
    default:
      tx.content = content ?? "Seu texto aqui";
      tx.size = 96 * k;
  }
  edit("Adicionar texto", (p) => {
    const r = textTrack(p);
    clip.trackId = r.trackId;
    return { ...r.project, clips: [...r.project.clips, clip] };
  });
  setState({ selection: [clip.id], rightTab: "props" });
}

export function addEmoji(emoji: string) {
  addText("plain", emoji);
  const id = getState().selection[0];
  patchClips([id], (c) => ({ label: "Emoji", text: { ...c.text!, size: 240 * (getState().project.height / 1080), shadow: false } }), "Emoji");
}

export function addShape(kind: ShapeKind) {
  const s = getState();
  const clip = newClip({ trackId: "", type: "shape", start: s.playhead, duration: 4, label: "Forma" });
  clip.shape = { ...defaultShape(), kind };
  if (kind === "arrow") clip.shape.fill = "#ffcc00";
  if (kind === "line") clip.shape.h = 20;
  edit("Adicionar forma", (p) => {
    const r = textTrack(p);
    clip.trackId = r.trackId;
    return { ...r.project, clips: [...r.project.clips, clip] };
  });
  setState({ selection: [clip.id], rightTab: "props" });
}

// ---------------------------------------------------------------- cut / split / delete
export function splitAt(t: number, onlySelected = true) {
  const s = getState();
  const sel = onlySelected && s.selection.length ? s.selection : null;
  const targets = s.project.clips.filter(
    (c) => (!sel || sel.includes(c.id)) && t > c.start + 0.02 && t < c.start + c.duration - 0.02 && !trackLocked(s.project, c.trackId),
  );
  if (!targets.length) return toast("Posicione o cursor sobre um clipe (e selecione-o) para dividir.");
  const ids = new Set(targets.map((c) => c.id));
  const created: string[] = [];
  edit("Dividir clipe", (p) => {
    const out: Clip[] = [];
    for (const c of p.clips) {
      if (!ids.has(c.id)) {
        out.push(c);
        continue;
      }
      const cut = t - c.start;
      const b: Clip = cloneClip(c);
      b.id = uid();
      b.start = t;
      b.duration = c.duration - cut;
      b.inPoint = c.inPoint + cut * c.speed;
      b.transIn = undefined;
      b.audio.fadeIn = 0;
      b.kf = {};
      for (const key of Object.keys(c.kf) as KfProp[]) {
        const arr = c.kf[key]!;
        b.kf[key] = arr.map((k) => ({ ...k, t: k.t - cut }));
      }
      if (c.text?.typewriter) b.text = { ...c.text, typewriter: false };
      out.push({ ...c, duration: cut, transOut: undefined, audio: { ...c.audio, fadeOut: 0 } }, b);
      created.push(b.id);
    }
    return { ...p, clips: out };
  });
}

export const splitAtPlayhead = () => splitAt(getState().playhead);

export function deleteClips(ids: string[], ripple: boolean) {
  const s = getState();
  const del = s.project.clips.filter((c) => ids.includes(c.id) && !trackLocked(s.project, c.trackId));
  if (!del.length) return;
  const delIds = new Set(del.map((c) => c.id));
  edit(ripple ? "Ripple Delete" : "Excluir clipes", (p) => {
    let clips = p.clips.filter((c) => !delIds.has(c.id));
    if (ripple) {
      for (const d of [...del].sort((a, b) => b.start - a.start)) {
        const end = d.start + d.duration;
        clips = clips.map((c) =>
          c.trackId === d.trackId && c.start >= end - 1e-6 ? { ...c, start: Math.max(0, c.start - d.duration) } : c,
        );
      }
    }
    return { ...p, clips };
  });
  setState({ selection: s.selection.filter((i) => !delIds.has(i)) });
}

export const deleteSelection = (ripple = getState().ripple) => deleteClips(getState().selection, ripple);

export function copySelection() {
  const s = getState();
  const cl = s.project.clips.filter((c) => s.selection.includes(c.id)).map(cloneClip);
  if (!cl.length) return;
  setState({ clipboard: cl });
  toast(`${cl.length} clipe(s) copiado(s)`);
}
export function cutSelection() {
  copySelection();
  deleteSelection(false);
}

export function pasteClips() {
  const s = getState();
  if (!s.clipboard.length) return;
  const base = Math.min(...s.clipboard.map((c) => c.start));
  const gmap = new Map<string, string>();
  const created: Clip[] = [];
  edit("Colar", (p) => {
    let proj = p;
    for (const c of s.clipboard) {
      const n = cloneClip(c);
      n.id = uid();
      n.start = s.playhead + (c.start - base);
      if (n.group) {
        if (!gmap.has(n.group)) gmap.set(n.group, uid());
        n.group = gmap.get(n.group);
      }
      const tr = proj.tracks.find((t) => t.id === c.trackId && !t.locked);
      if (tr) n.trackId = tr.id;
      else {
        const r = placeOnTrack(proj, c.type === "audio" ? "audio" : "video", n.start, n.duration);
        proj = r.project;
        n.trackId = r.trackId;
      }
      created.push(n);
    }
    return { ...proj, clips: [...proj.clips, ...created] };
  });
  setState({ selection: created.map((c) => c.id) });
}

export function duplicateSelection() {
  const s = getState();
  const src = s.project.clips.filter((c) => s.selection.includes(c.id));
  if (!src.length) return;
  const minS = Math.min(...src.map((c) => c.start));
  const maxE = Math.max(...src.map((c) => c.start + c.duration));
  const gmap = new Map<string, string>();
  const created = src.map((c) => {
    const n = cloneClip(c);
    n.id = uid();
    n.start = c.start + (maxE - minS);
    if (n.group) {
      if (!gmap.has(n.group)) gmap.set(n.group, uid());
      n.group = gmap.get(n.group);
    }
    return n;
  });
  edit("Duplicar clipes", (p) => ({ ...p, clips: [...p.clips, ...created] }));
  setState({ selection: created.map((c) => c.id) });
}

export function groupSelection() {
  const s = getState();
  if (s.selection.length < 2) return toast("Selecione dois ou mais clipes para agrupar.");
  const g = uid();
  patchClips(s.selection, { group: g }, "Agrupar clipes");
  toast("Clipes agrupados", "ok");
}
export function ungroupSelection() {
  const s = getState();
  patchClips(s.selection, { group: undefined }, "Desagrupar clipes");
}

// ---------------------------------------------------------------- tracks & markers
export function addTrack(kind: TrackKind) {
  edit("Adicionar faixa", (p) => {
    const n = p.tracks.filter((t) => t.kind === kind).length + 1;
    const nt = newTrack(kind, `${kind === "video" ? "Vídeo" : kind === "audio" ? "Áudio" : "Texto"} ${n}`);
    const tracks = [...p.tracks];
    if (kind === "audio") tracks.push(nt);
    else if (kind === "text") tracks.unshift(nt);
    else {
      const i = tracks.findIndex((t) => t.kind === "video");
      tracks.splice(i < 0 ? 0 : i, 0, nt);
    }
    return { ...p, tracks };
  });
}

export function removeTrack(id: string) {
  const p = getState().project;
  const has = p.clips.some((c) => c.trackId === id);
  if (has && !confirm("Esta faixa contém clipes. Excluir a faixa e todos os seus clipes?")) return;
  edit("Excluir faixa", (pr) => ({ ...pr, tracks: pr.tracks.filter((t) => t.id !== id), clips: pr.clips.filter((c) => c.trackId !== id) }));
}

export function patchTrack(id: string, patch: Partial<Track>, key?: string) {
  edit("Alterar faixa", (p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }), key);
}

export function addMarker(t = getState().playhead) {
  edit("Adicionar marcador", (p) => ({ ...p, markers: [...p.markers, { id: uid(), t, label: `Marcador ${p.markers.length + 1}` }] }));
}
export function removeMarker(id: string) {
  edit("Remover marcador", (p) => ({ ...p, markers: p.markers.filter((m) => m.id !== id) }));
}
export function renameMarker(id: string, label: string) {
  edit("Renomear marcador", (p) => ({ ...p, markers: p.markers.map((m) => (m.id === id ? { ...m, label } : m)) }), "mk" + id);
}

export function setIn() {
  setState({ inPoint: getState().playhead });
}
export function setOut() {
  setState({ outPoint: getState().playhead });
}
export function clearInOut() {
  setState({ inPoint: null, outPoint: null });
}

export function jumpEdit(dir: 1 | -1) {
  const s = getState();
  const pts = new Set<number>([0]);
  for (const c of s.project.clips) {
    pts.add(c.start);
    pts.add(c.start + c.duration);
  }
  const arr = [...pts].sort((a, b) => a - b);
  const t = s.playhead;
  const eps = 0.5 / s.project.fps;
  const next = dir > 0 ? arr.find((x) => x > t + eps) : [...arr].reverse().find((x) => x < t - eps);
  engine.pause();
  engine.seek(next ?? (dir > 0 ? projectDuration(s.project) : 0));
}

// ---------------------------------------------------------------- properties, keyframes
export type NumProp = "x" | "y" | "scale" | "rotation" | "opacity" | "volume";

export function setProp(ids: string[], prop: NumProp, value: number, label = "Propriedade") {
  const s = getState();
  edit(
    label,
    (p) => ({
      ...p,
      clips: p.clips.map((c) => {
        if (!ids.includes(c.id)) return c;
        const kfs = c.kf[prop];
        if (kfs && kfs.length) {
          const rel = clamp(s.playhead - c.start, 0, c.duration);
          return { ...c, kf: { ...c.kf, [prop]: upsertKf(kfs, rel, value, s.project.fps) } };
        }
        return { ...c, [prop]: value };
      }),
    }),
    `${prop}:${ids.join()}`,
  );
}

function upsertKf(kfs: Keyframe[], rel: number, v: number, fps: number): Keyframe[] {
  const eps = 0.5 / fps;
  const i = kfs.findIndex((k) => Math.abs(k.t - rel) < eps);
  if (i >= 0) return kfs.map((k, j) => (j === i ? { ...k, v } : k));
  return [...kfs, { t: rel, v, ease: "smooth" as const }].sort((a, b) => a.t - b.t);
}

export function addKeyframe(clipId: string, prop: KfProp, value: number) {
  const s = getState();
  const c = getClip(clipId);
  if (!c) return;
  const rel = clamp(s.playhead - c.start, 0, c.duration);
  edit("Adicionar keyframe", (p) => ({
    ...p,
    clips: p.clips.map((x) => (x.id === clipId ? { ...x, kf: { ...x.kf, [prop]: upsertKf(x.kf[prop] ?? [], rel, value, s.project.fps) } } : x)),
  }));
}

export function patchKeyframe(clipId: string, prop: KfProp, index: number, patch: Partial<Keyframe>) {
  edit(
    "Editar keyframe",
    (p) => ({
      ...p,
      clips: p.clips.map((x) => {
        if (x.id !== clipId) return x;
        const arr = (x.kf[prop] ?? []).map((k, i) => (i === index ? { ...k, ...patch } : k)).sort((a, b) => a.t - b.t);
        return { ...x, kf: { ...x.kf, [prop]: arr } };
      }),
    }),
    `kf:${clipId}:${prop}:${index}`,
  );
}

export function removeKeyframe(clipId: string, prop: KfProp, index: number) {
  edit("Remover keyframe", (p) => ({
    ...p,
    clips: p.clips.map((x) => {
      if (x.id !== clipId) return x;
      const arr = (x.kf[prop] ?? []).filter((_, i) => i !== index);
      const kf = { ...x.kf };
      if (arr.length) kf[prop] = arr;
      else delete kf[prop];
      return { ...x, kf };
    }),
  }));
}

export function clearKeyframes(clipId: string, prop: KfProp) {
  edit("Limpar keyframes", (p) => ({
    ...p,
    clips: p.clips.map((x) => {
      if (x.id !== clipId) return x;
      const kf = { ...x.kf };
      delete kf[prop];
      return { ...x, kf };
    }),
  }));
}

export function setClipSpeed(ids: string[], speed: number) {
  edit(
    "Alterar velocidade",
    (p) => ({
      ...p,
      clips: p.clips.map((c) => {
        if (!ids.includes(c.id) || (c.type !== "video" && c.type !== "audio")) return c;
        const src = c.duration * c.speed;
        return { ...c, speed, duration: Math.max(0.05, src / speed) };
      }),
    }),
    `speed:${ids.join()}`,
  );
}

export function setClipDuration(id: string, dur: number) {
  const c = getClip(id);
  if (!c) return;
  let d = Math.max(0.05, dur);
  const m = getMedia(c.mediaId);
  if (m && c.type !== "image" && m.duration > 0) d = Math.min(d, (m.duration - c.inPoint) / c.speed);
  patchClips([id], { duration: d }, "Alterar duração", `dur:${id}`);
}

export function fitClip(id: string, mode: "fit" | "fill") {
  const c = getClip(id);
  const m = getMedia(c?.mediaId);
  if (!c || !m || !m.width) return;
  const p = getState().project;
  const a = (m.width * (1 - c.crop.l - c.crop.r)) / (m.height * (1 - c.crop.t - c.crop.b));
  const pa = p.width / p.height;
  const sc = mode === "fit" ? 1 : a > pa ? a / pa : pa / a;
  patchClips([id], { scale: sc, x: 0, y: 0, kf: { ...c.kf, scale: undefined, x: undefined, y: undefined } }, mode === "fit" ? "Ajustar à tela" : "Preencher tela");
}

// ---------------------------------------------------------------- effects & transitions
export function addEffect(type: string, ids = getState().selection) {
  const def = effectDef(type);
  if (!def) return;
  const targets = getState().project.clips.filter((c) => ids.includes(c.id) && c.type !== "audio");
  if (!targets.length) return toast("Selecione um clipe visual na Timeline para aplicar o efeito.");
  const params = Object.fromEntries(def.params.map((p) => [p.key, p.def]));
  patchClips(targets.map((c) => c.id), (c) => ({ effects: [...c.effects, { id: uid(), type, params: { ...params }, enabled: true }] }), `Efeito ${def.name}`);
  setState({ rightTab: "fx" });
}

export function patchEffect(clipId: string, fxId: string, fn: (e: EffectInst) => EffectInst, key?: string) {
  patchClips([clipId], (c) => ({ effects: c.effects.map((e) => (e.id === fxId ? fn(e) : e)) }), "Parâmetro de efeito", key ?? `fx:${fxId}`);
}
export function removeEffect(clipId: string, fxId: string) {
  patchClips([clipId], (c) => ({ effects: c.effects.filter((e) => e.id !== fxId) }), "Remover efeito");
}
export function moveEffect(clipId: string, fxId: string, dir: -1 | 1) {
  patchClips(
    [clipId],
    (c) => {
      const i = c.effects.findIndex((e) => e.id === fxId);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= c.effects.length) return {};
      const arr = [...c.effects];
      [arr[i], arr[j]] = [arr[j], arr[i]];
      return { effects: arr };
    },
    "Reordenar efeitos",
  );
}

export function setTransition(ids: string[], side: "in" | "out", tr: Transition | null) {
  patchClips(ids, side === "in" ? { transIn: tr ?? undefined } : { transOut: tr ?? undefined }, "Transição", `tr:${side}:${ids.join()}`);
}
export function applyTransition(type: string, side: "in" | "out", ids = getState().selection) {
  if (!ids.length) return toast("Selecione um clipe na Timeline para aplicar a transição.");
  const exist = (c: Clip) => (side === "in" ? c.transIn : c.transOut);
  patchClips(
    ids,
    (c) => {
      const old = exist(c);
      const tr: Transition = { type, duration: Math.min(old?.duration ?? 1, c.duration), dir: old?.dir ?? "left", intensity: old?.intensity ?? 1 };
      return side === "in" ? { transIn: tr } : { transOut: tr };
    },
    "Aplicar transição",
  );
  setState({ rightTab: "props" });
}

// ---------------------------------------------------------------- presets
export interface Preset<T> {
  name: string;
  data: T;
}
export function loadPresets<T>(key: string): Preset<T>[] {
  try {
    return JSON.parse(localStorage.getItem(key) || "[]") as Preset<T>[];
  } catch {
    return [];
  }
}
export function savePreset<T>(key: string, name: string, data: T) {
  const list = loadPresets<T>(key).filter((p) => p.name !== name);
  list.push({ name, data });
  localStorage.setItem(key, JSON.stringify(list));
}
export function deletePreset(key: string, name: string) {
  localStorage.setItem(key, JSON.stringify(loadPresets(key).filter((p) => p.name !== name)));
}

// ---------------------------------------------------------------- audio / analysis tools
export function detachAudio(id: string) {
  const c = getClip(id);
  if (!c || c.type !== "video") return;
  const g = uid();
  const a = newClip({ trackId: "", type: "audio", mediaId: c.mediaId, label: `${c.label} (áudio)`, start: c.start, duration: c.duration, inPoint: c.inPoint, speed: c.speed, group: g });
  a.volume = c.volume;
  edit("Separar áudio", (p) => {
    const r = placeOnTrack(p, "audio", c.start, c.duration);
    a.trackId = r.trackId;
    return { ...r.project, clips: [...r.project.clips.map((x) => (x.id === id ? { ...x, volume: 0, group: g } : x)), a] };
  });
  toast("Áudio separado em uma faixa de áudio (agrupado com o vídeo).", "ok");
}

export function normalizeClip(id: string) {
  const c = getClip(id);
  const m = getMedia(c?.mediaId);
  if (!c || !m) return;
  if (!m.peaks) return toast("A forma de onda deste arquivo ainda não foi analisada (ou o arquivo não possui áudio).", "error");
  const g = peakGain(m.peaks, c.inPoint, c.inPoint + c.duration * c.speed, -1);
  patchClips([id], (x) => ({ audio: { ...x.audio, gainDb: Math.round(20 * Math.log10(g) * 10) / 10 } }), "Normalizar volume");
  toast(`Volume normalizado para pico de -1 dBFS (${(20 * Math.log10(g)).toFixed(1)} dB).`, "ok");
}

export function removeSilence(id: string, thDb: number, minDur: number) {
  const c = getClip(id);
  const m = getMedia(c?.mediaId);
  if (!c || !m || (c.type !== "audio" && c.type !== "video")) return toast("Selecione um clipe de áudio ou vídeo.");
  if (!m.peaks) return toast("A análise de áudio ainda não terminou ou o arquivo não possui áudio.", "error");
  const from = c.inPoint;
  const to = c.inPoint + c.duration * c.speed;
  const sil = silenceRanges(m.peaks, from, to, thDb, minDur);
  if (!sil.length) return toast("Nenhum trecho de silêncio encontrado com estes parâmetros.");
  const keep: [number, number][] = [];
  let cur = from;
  for (const [a, b] of sil) {
    if (a - cur > 0.05) keep.push([cur, a]);
    cur = b;
  }
  if (to - cur > 0.05) keep.push([cur, to]);
  const news: Clip[] = [];
  let pos = c.start;
  keep.forEach(([a, b], i) => {
    const n = cloneClip(c);
    n.id = uid();
    n.start = pos;
    n.inPoint = a;
    n.duration = (b - a) / c.speed;
    n.kf = {};
    if (i > 0) n.transIn = undefined;
    if (i < keep.length - 1) n.transOut = undefined;
    pos += n.duration;
    news.push(n);
  });
  const removed = c.duration - (pos - c.start);
  edit("Remover silêncio", (p) => ({
    ...p,
    clips: [
      ...p.clips
        .filter((x) => x.id !== id)
        .map((x) => (x.trackId === c.trackId && x.start >= c.start + c.duration - 1e-6 ? { ...x, start: x.start - removed } : x)),
      ...news,
    ],
  }));
  setState({ selection: news.map((n) => n.id) });
  toast(`${sil.length} trecho(s) de silêncio removido(s) — ${removed.toFixed(1)} s economizados.`, "ok");
}

export async function sceneDetect(id: string, threshold: number, split: boolean) {
  const c = getClip(id);
  const m = getMedia(c?.mediaId);
  if (!c || !m || c.type !== "video" || !m.url) return toast("Selecione um clipe de vídeo.");
  setState({ busy: "Detectando cenas…", progress: 0 });
  try {
    const cuts = await detectScenes(m.url, c.inPoint, c.inPoint + c.duration * c.speed, threshold, (p) => setState({ progress: p }));
    const times = cuts.map((t) => c.start + (t - c.inPoint) / c.speed);
    if (!times.length) toast("Nenhuma troca de cena detectada. Tente reduzir o limiar.");
    else if (split) {
      engine.pause();
      for (const t of times.sort((a, b) => b - a)) splitAt(t, false);
      toast(`${times.length} cortes aplicados.`, "ok");
    } else {
      edit("Marcadores de cena", (p) => ({
        ...p,
        markers: [...p.markers, ...times.map((t, i) => ({ id: uid(), t, label: `Cena ${i + 2}` }))],
      }));
      toast(`${times.length} cena(s) detectada(s) e marcada(s).`, "ok");
    }
  } catch (e) {
    toast(`Falha na detecção de cenas: ${(e as Error).message}`, "error");
  } finally {
    setState({ busy: null });
  }
}

export function autoColor(id: string) {
  const c = getClip(id);
  if (!c) return;
  const img = engine.sampleClip(c);
  if (!img) return toast("Posicione o cursor sobre o clipe (frame carregado) para analisar a imagem.");
  const r = analyseFrame(img);
  patchClips([id], (x) => ({ color: { ...x.color, ...r } }), "Correção automática");
  toast("Correção automática aplicada (níveis, saturação e balanço de branco).", "ok");
}

export async function freezeFrame(id: string) {
  const s = getState();
  const c = getClip(id);
  if (!c || c.type !== "video") return toast("Selecione um clipe de vídeo.");
  const t = s.playhead;
  if (t <= c.start || t >= c.start + c.duration) return toast("Posicione o cursor dentro do clipe.");
  const cap = await engine.captureClipFrame(c);
  if (!cap) return toast("Não foi possível capturar o quadro (aguarde o carregamento).", "error");
  const file = new File([cap.blob], "Quadro congelado.png", { type: "image/png" });
  const item = await addMediaFile(file);
  if (!item) return;
  const holdDur = 3;
  const cut = t - c.start;
  const freeze = cloneClip(c);
  Object.assign(freeze, { id: uid(), type: "image" as const, mediaId: item.id, label: "Quadro congelado", start: t, duration: holdDur, inPoint: 0, speed: 1, kf: {}, group: undefined });
  const tail = cloneClip(c);
  Object.assign(tail, { id: uid(), start: t + holdDur, duration: c.duration - cut, inPoint: c.inPoint + cut * c.speed, transIn: undefined, kf: {} });
  edit("Congelar quadro", (p) => ({
    ...p,
    clips: [
      ...p.clips.map((x) => {
        if (x.id === id) return { ...x, duration: cut, transOut: undefined };
        if (x.trackId === c.trackId && x.start >= c.start + c.duration - 1e-6) return { ...x, start: x.start + holdDur };
        return x;
      }),
      freeze,
      tail,
    ],
  }));
  setState({ selection: [freeze.id] });
}

// ---------------------------------------------------------------- media
export function updateMedia(id: string, patch: Partial<MediaItem>) {
  setState((s) => ({ media: s.media.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
}

async function addMediaFile(file: File): Promise<MediaItem | null> {
  const kind = kindOf(file);
  if (!kind) return null;
  const s = getState();
  const missing = s.media.find((m) => m.missing && m.name === file.name && m.kind === kind);
  try {
    const pr = await probe(file);
    const nativePath = await persistImportedMedia(file);
    const nativeInfo = nativePath ? await probeNativeMedia(nativePath).catch(() => null) : null;
    const probedDuration = nativeInfo?.duration && nativeInfo.duration > 0 ? nativeInfo.duration : pr.duration;
    const probedWidth = nativeInfo?.width && nativeInfo.width > 0 ? nativeInfo.width : pr.width;
    const probedHeight = nativeInfo?.height && nativeInfo.height > 0 ? nativeInfo.height : pr.height;
    let item: MediaItem;
    if (missing) {
      item = { ...missing, url: pr.url, file, nativePath: nativePath ?? missing.nativePath, duration: probedDuration, width: probedWidth, height: probedHeight, thumb: pr.thumb ?? missing.thumb, size: file.size, missing: false };
      setState((st) => ({ media: st.media.map((m) => (m.id === missing.id ? item : m)) }));
    } else {
      item = {
        id: uid(),
        name: file.name,
        kind: pr.kind,
        duration: probedDuration,
        width: probedWidth,
        height: probedHeight,
        size: file.size,
        favorite: false,
        tag: "",
        folder: "",
        thumb: pr.thumb,
        url: pr.url,
        nativePath,
        file,
      };
      setState((st) => ({ media: [...st.media, item] }));
    }
    if (kind !== "image") {
      void decodePeaks(file).then((peaks) => {
        if (peaks) updateMedia(item.id, { peaks });
      });
    }
    return item;
  } catch (e) {
    toast((e as Error).message, "error");
    return null;
  }
}

export async function importFiles(files: File[]) {
  if (!files.length) return;
  setState({ busy: "Importando mídias…", progress: 0 });
  let n = 0;
  let relinked = 0;
  try {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const e = (f.name.split(".").pop() || "").toLowerCase();
      if (e === "srt" || e === "vtt") await importSubtitles(f);
      else if (e === "cube") await importLut(f);
      else if (e === "gcpkg") toast("Use Arquivo > Abrir projeto para abrir um pacote portátil .gcpkg.", "info");
      else if (e === "gcp" || e === "cfp" || (e === "json" && (f.name.toLowerCase().includes("gulacut") || f.name.toLowerCase().includes("clipforge")))) await openProjectFile(f);
      else {
        const wasMissing = getState().media.some((m) => m.missing && m.name === f.name);
        const it = await addMediaFile(f);
        if (it) {
          n++;
          if (wasMissing) relinked++;
        } else if (!kindOf(f)) toast(`Formato não suportado: ${f.name}`, "error");
      }
      setState({ progress: (i + 1) / files.length });
    }
    if (n) toast(`${n} arquivo(s) importado(s)${relinked ? ` (${relinked} reconectado(s))` : ""}.`, "ok");
  } finally {
    setState({ busy: null });
  }
}

export async function importImageSequence(files: File[]) {
  const imgs = files.filter((f) => kindOf(f) === "image").sort((a, b) => naturalSort(a.name, b.name));
  if (imgs.length < 2) return toast("Selecione duas ou mais imagens numeradas.", "error");
  setState({ busy: "Importando sequência…", progress: 0 });
  const fps = getState().project.fps;
  const items: MediaItem[] = [];
  for (let i = 0; i < imgs.length; i++) {
    const it = await addMediaFile(imgs[i]);
    if (it) items.push(it);
    setState({ progress: (i + 1) / imgs.length });
  }
  setState({ busy: null });
  if (!items.length) return;
  const start = getState().playhead;
  const g = uid();
  const clips: Clip[] = [];
  edit("Sequência de imagens", (p) => {
    const total = items.length / fps;
    const r = placeOnTrack(p, "video", start, total);
    items.forEach((it, i) => clips.push(newClip({ trackId: r.trackId, type: "image", mediaId: it.id, label: it.name, start: start + i / fps, duration: 1 / fps, group: g })));
    return { ...r.project, clips: [...r.project.clips, ...clips] };
  });
  setState({ selection: clips.map((c) => c.id) });
  toast(`Sequência com ${items.length} quadros inserida a ${fps} fps.`, "ok");
}

export function removeMedia(id: string) {
  const s = getState();
  const used = s.project.clips.filter((c) => c.mediaId === id);
  if (used.length && !confirm(`Esta mídia é usada em ${used.length} clipe(s) da Timeline. Remover a mídia e esses clipes?`)) return;
  const m = s.media.find((x) => x.id === id);
  if (used.length) edit("Remover mídia", (p) => ({ ...p, clips: p.clips.filter((c) => c.mediaId !== id) }));
  if (m?.url) setTimeout(() => URL.revokeObjectURL(m.url!), 500);
  setState({ media: s.media.filter((x) => x.id !== id), selection: s.selection.filter((i) => !used.some((u) => u.id === i)) });
}

export async function replaceMedia(id: string, file: File) {
  try {
    const kind = kindOf(file);
    const old = getMedia(id);
    if (!old || !kind) return toast("Arquivo inválido.", "error");
    if (kind !== old.kind) return toast("O novo arquivo precisa ser do mesmo tipo da mídia original.", "error");
    const pr = await probe(file);
    if (old.url) URL.revokeObjectURL(old.url);
    updateMedia(id, { url: pr.url, file, duration: probedDuration, width: probedWidth, height: probedHeight, thumb: pr.thumb ?? old.thumb, size: file.size, name: file.name, missing: false, peaks: undefined });
    if (kind !== "image") void decodePeaks(file).then((peaks) => peaks && updateMedia(id, { peaks }));
    toast(`Mídia substituída por ${file.name}.`, "ok");
  } catch (e) {
    toast((e as Error).message, "error");
  }
}

// ---------------------------------------------------------------- subtitles / LUT
export async function importSubtitles(file: File) {
  const items = parseSubs(await file.text());
  if (!items.length) return toast(`Nenhuma legenda encontrada em ${file.name}.`, "error");
  const k = getState().project.height / 1080;
  edit("Importar legendas", (p) => {
    let proj = p;
    let tr = proj.tracks.find((t) => t.kind === "text" && t.name === "Legendas");
    if (!tr) {
      tr = newTrack("text", "Legendas");
      proj = { ...proj, tracks: [tr, ...proj.tracks] };
    }
    const clips = items.map((it) => {
      const c = newClip({ trackId: tr!.id, type: "text", start: it.start, duration: Math.max(0.2, it.end - it.start), label: it.text.split("\n")[0].slice(0, 30) });
      c.text = { ...defaultText(it.text), size: 56 * k, bgOpacity: 0.55, shadow: false, bold: false, subtitle: true };
      c.y = proj.height * 0.38;
      return c;
    });
    return { ...proj, clips: [...proj.clips, ...clips] };
  });
  toast(`${items.length} legendas importadas.`, "ok");
}

export function exportSubtitles() {
  const subs = getState()
    .project.clips.filter((c) => c.type === "text" && c.text?.subtitle)
    .sort((a, b) => a.start - b.start)
    .map((c) => ({ start: c.start, end: c.start + c.duration, text: c.text!.content }));
  if (!subs.length) return toast("Não há legendas no projeto.");
  downloadBlob(new Blob([toSrt(subs)], { type: "text/plain" }), `${getState().project.name}.srt`);
}

export function newSubtitle() {
  addText("caption", "Nova legenda");
}

export async function importLut(file: File) {
  try {
    const lut = parseCube(await file.text(), file.name.replace(/\.cube$/i, ""));
    const id = uid();
    edit("Importar LUT", (p) => ({ ...p, luts: { ...p.luts, [id]: lut } }));
    const sel = getState().selection;
    if (sel.length) patchClips(sel, (c) => ({ color: { ...c.color, lutId: id, lutAmount: 1 } }), "Aplicar LUT");
    toast(`LUT "${lut.name}" importada${sel.length ? " e aplicada" : ""}.`, "ok");
  } catch (e) {
    toast((e as Error).message, "error");
  }
}

// ---------------------------------------------------------------- project files
const FORMAT = "gula-cut-project";
const LEGACY_FORMAT = "clipforge-project";

export function serialize(): string {
  const s = getState();
  const media = s.media.map((m) => ({
    id: m.id,
    name: m.name,
    kind: m.kind,
    duration: m.duration,
    width: m.width,
    height: m.height,
    size: m.size,
    favorite: m.favorite,
    tag: m.tag,
    folder: m.folder,
    thumb: m.thumb,
    nativePath: m.nativePath,
    missing: m.missing,
  }));
  return JSON.stringify({ format: FORMAT, version: 1, savedAt: Date.now(), project: s.project, media });
}

export function loadProjectJson(json: string, fileName = "") {
  const data = JSON.parse(json);
  if ((data.format !== FORMAT && data.format !== LEGACY_FORMAT) || !data.project) throw new Error("Arquivo de projeto inválido ou de outra versão.");
  const base = newProject();
  const prj = data.project as Project;
  const project: Project = {
    ...base,
    ...prj,
    clips: (prj.clips || []).map((c) => ({ ...newClip({ trackId: c.trackId, type: c.type, start: c.start, duration: c.duration }), ...c })),
    luts: prj.luts || {},
    markers: prj.markers || [],
  };
  const cur = getState().media;
  const media: MediaItem[] = ((data.media || []) as MediaItem[]).map((m) => {
    const live = cur.find((c) => c.url && (c.id === m.id || (c.name === m.name && c.size === m.size)));
    if (live) return { ...m, id: live.id, url: live.url, nativePath: live.nativePath ?? m.nativePath, file: live.file, peaks: live.peaks, thumb: live.thumb, missing: false };
    const nativeUrl = isDesktop() ? nativeAssetUrl(m.nativePath) : undefined;
    if (nativeUrl && m.nativePath) return { ...m, url: nativeUrl, nativePath: m.nativePath, missing: false };
    return { ...m, missing: true };
  });
  // remap ids if reused
  const remap = new Map<string, string>();
  ((data.media || []) as MediaItem[]).forEach((m, i) => remap.set(m.id, media[i].id));
  project.clips = project.clips.map((c) => (c.mediaId && remap.has(c.mediaId) ? { ...c, mediaId: remap.get(c.mediaId) } : c));
  for (const m of cur) if (m.url && !media.some((x) => x.id === m.id)) media.push(m);
  setState({ project, media, past: [], future: [], selection: [], playhead: 0, playing: false, dirty: false, fileName, inPoint: null, outPoint: null, lastKey: "" });
  const miss = media.filter((m) => m.missing).length;
  if (miss) toast(`${miss} mídia(s) ausente(s). Importe novamente os arquivos com o mesmo nome (ou use "Substituir mídia") para reconectá-las.`, "error");
  engine.markDirty();
}

let fileHandle: FileSystemFileHandle | null = null;
type SaveWindow = Window & {
  showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandle>;
};

export function pushVersion(label: string) {
  try {
    const list = getVersions();
    list.unshift({ ts: Date.now(), label, json: serialize() });
    let l = list.slice(0, 8);
    for (;;) {
      try {
        localStorage.setItem("cf:versions", JSON.stringify(l));
        break;
      } catch {
        if (l.length <= 1) break;
        l = l.slice(0, -1);
      }
    }
  } catch {
    /* ignore */
  }
}
export interface Version {
  ts: number;
  label: string;
  json: string;
}
export function getVersions(): Version[] {
  try {
    return JSON.parse(localStorage.getItem("cf:versions") || "[]") as Version[];
  } catch {
    return [];
  }
}

export async function saveProject(asNew = false) {
  const s = getState();
  const json = serialize();
  const safeName = s.project.name.replace(/[\\/:*?"<>|]/g, "_");
  const name = `${safeName}.gcp`;
  try {
    if (isDesktop()) {
      const existingPath = !asNew && s.fileName.toLowerCase().endsWith(".gcpkg") ? s.fileName : undefined;
      const path = await savePortableProject(json, safeName, existingPath);
      if (!path) return;
      setState({ fileName: path, dirty: false });
      pushVersion(asNew ? "Salvar como pacote portátil" : "Salvar pacote portátil");
      toast("Projeto portátil salvo com as mídias incluídas.", "ok");
      return;
    }
    const w = window as SaveWindow;
    if (w.showSaveFilePicker) {
      if (asNew || !fileHandle) {
        fileHandle = await w.showSaveFilePicker({ suggestedName: name, types: [{ description: "Projeto Gula Cut", accept: { "application/json": [".gcp", ".cfp"] } }] });
      }
      const wr = await fileHandle.createWritable();
      await wr.write(json);
      await wr.close();
      setState({ fileName: fileHandle.name, dirty: false });
    } else {
      downloadBlob(new Blob([json], { type: "application/json" }), name);
      setState({ fileName: name, dirty: false });
    }
    pushVersion(asNew ? "Salvar como" : "Salvar");
    toast("Projeto salvo.", "ok");
  } catch (e) {
    if ((e as Error).name !== "AbortError") toast(`Erro ao salvar: ${(e as Error).message}`, "error");
  }
}

export async function openProjectBundle() {
  try {
    const opened = await openPortableProject();
    if (!opened) return;
    loadProjectJson(opened.json, opened.path);
    fileHandle = null;
    toast(`Projeto "${getState().project.name}" aberto.`, "ok");
  } catch (e) {
    toast(`Não foi possível abrir o pacote: ${(e as Error).message}`, "error");
  }
}

export async function openProjectFile(file: File) {
  try {
    loadProjectJson(await file.text(), file.name);
    fileHandle = null;
    toast(`Projeto "${getState().project.name}" aberto.`, "ok");
  } catch (e) {
    toast(`Não foi possível abrir o projeto: ${(e as Error).message}`, "error");
  }
}

export function confirmDiscard(): boolean {
  return !getState().dirty || confirm("Há alterações não salvas. Deseja descartá-las?");
}

export function newProjectFromTemplate(w: number, h: number, fps: number, name?: string) {
  if (!confirmDiscard()) return;
  for (const m of getState().media) if (m.url) URL.revokeObjectURL(m.url);
  fileHandle = null;
  setState({ project: newProject(name, w, h, fps), media: [], past: [], future: [], selection: [], playhead: 0, playing: false, dirty: false, fileName: "", inPoint: null, outPoint: null, dialog: null });
  engine.markDirty();
}

export function autosave() {
  const s = getState();
  if (!s.dirty) return;
  try {
    localStorage.setItem("cf:autosave", serialize());
    localStorage.setItem("cf:autosaveAt", String(Date.now()));
  } catch {
    /* quota */
  }
}
export function hasRecovery(): boolean {
  try {
    const j = localStorage.getItem("cf:autosave");
    if (!j) return false;
    return (JSON.parse(j).project?.clips?.length ?? 0) > 0;
  } catch {
    return false;
  }
}
export function recoverAutosave() {
  try {
    loadProjectJson(localStorage.getItem("cf:autosave") || "", "recuperado");
    setState({ dirty: true, dialog: null });
    toast("Projeto recuperado do salvamento automático.", "ok");
  } catch (e) {
    toast((e as Error).message, "error");
  }
}

export function setProjectSettings(patch: Partial<Pick<Project, "name" | "width" | "height" | "fps" | "background">>) {
  edit("Configurações do projeto", (p) => ({ ...p, ...patch }), "projset");
}

// ---------------------------------------------------------------- layout & prefs
export const WORKSPACES: Record<string, { layout: Partial<Layout>; left: LeftTab; right: RightTab }> = {
  Edição: { layout: { left: 320, right: 340, timeline: 300 }, left: "media", right: "props" },
  Cor: { layout: { left: 240, right: 420, timeline: 220 }, left: "media", right: "color" },
  Áudio: { layout: { left: 280, right: 380, timeline: 340 }, left: "media", right: "mixer" },
  Efeitos: { layout: { left: 360, right: 340, timeline: 260 }, left: "effects", right: "fx" },
  Animação: { layout: { left: 280, right: 400, timeline: 260 }, left: "text", right: "anim" },
  Legendas: { layout: { left: 380, right: 320, timeline: 240 }, left: "subs", right: "props" },
};

export function setWorkspace(name: string) {
  const w = WORKSPACES[name];
  if (!w) return;
  const layout = { ...getState().layout, ...w.layout };
  localStorage.setItem("cf:layout", JSON.stringify(layout));
  localStorage.setItem("cf:workspace", JSON.stringify(name));
  setState({ layout, leftTab: w.left, rightTab: w.right, workspace: name });
}
export function setLayout(patch: Partial<Layout>) {
  const layout = { ...getState().layout, ...patch };
  localStorage.setItem("cf:layout", JSON.stringify(layout));
  setState({ layout });
}
export function resetLayout() {
  localStorage.setItem("cf:layout", JSON.stringify(DEFAULT_LAYOUT));
  localStorage.setItem("cf:workspace", JSON.stringify("Edição"));
  setState({ layout: DEFAULT_LAYOUT, leftTab: "media", rightTab: "props", workspace: "Edição" });
  toast("Layout original restaurado.", "ok");
}
export function setTheme(theme: "dark" | "light") {
  localStorage.setItem("cf:theme", JSON.stringify(theme));
  setState({ theme });
}
export function setLang(lang: "pt" | "en") {
  localStorage.setItem("cf:lang", JSON.stringify(lang));
  setState({ lang });
}
export function setPreviewScale(v: number) {
  localStorage.setItem("cf:pscale", JSON.stringify(v));
  setState({ previewScale: v });
}
export function setShortcutMap(map: Record<string, string>) {
  localStorage.setItem("cf:shortcuts", JSON.stringify(map));
  setState({ shortcuts: map });
}
