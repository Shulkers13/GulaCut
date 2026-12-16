import type {
  AudioParams,
  ChromaParams,
  Clip,
  ColorParams,
  MaskParams,
  Project,
  ShapeParams,
  TextParams,
  Track,
  TrackKind,
} from "../types";
import { uid } from "./util";

export const defaultColor = (): ColorParams => ({
  brightness: 0,
  contrast: 0,
  saturation: 0,
  exposure: 0,
  temperature: 0,
  tint: 0,
  hue: 0,
  shadows: 0,
  highlights: 0,
  whites: 0,
  blacks: 0,
  lift: [0, 0],
  gamma: [0, 0],
  gain: [0, 0],
  curves: {
    m: [0, 0.25, 0.5, 0.75, 1],
    r: [0, 0.25, 0.5, 0.75, 1],
    g: [0, 0.25, 0.5, 0.75, 1],
    b: [0, 0.25, 0.5, 0.75, 1],
  },
  lutId: "",
  lutAmount: 1,
});

export const defaultAudio = (): AudioParams => ({
  fadeIn: 0,
  fadeOut: 0,
  pan: 0,
  eqLow: 0,
  eqMid: 0,
  eqHigh: 0,
  comp: 0,
  limiter: false,
  reverb: 0,
  echo: 0,
  denoise: false,
  keepPitch: true,
  gainDb: 0,
});

export const defaultChroma = (): ChromaParams => ({
  enabled: false,
  color: "#00ff00",
  similarity: 0.35,
  smooth: 0.1,
  spill: 0.3,
});

export const defaultMask = (): MaskParams => ({
  enabled: false,
  shape: "ellipse",
  x: 0,
  y: 0,
  w: 0.6,
  h: 0.6,
  feather: 0.05,
  invert: false,
});

export const defaultText = (content = "Seu texto aqui"): TextParams => ({
  content,
  font: "Inter, Arial, sans-serif",
  size: 96,
  color: "#ffffff",
  strokeColor: "#000000",
  strokeWidth: 0,
  shadow: true,
  shadowColor: "#000000",
  align: "center",
  bold: true,
  italic: false,
  spacing: 0,
  bgColor: "#000000",
  bgOpacity: 0,
  typewriter: false,
  subtitle: false,
});

export const defaultShape = (): ShapeParams => ({
  kind: "rect",
  fill: "#7c5cff",
  stroke: "#ffffff",
  strokeWidth: 0,
  w: 400,
  h: 240,
});

export function newClip(p: Partial<Clip> & Pick<Clip, "trackId" | "type" | "start" | "duration">): Clip {
  return {
    id: uid(),
    label: "",
    inPoint: 0,
    speed: 1,
    x: 0,
    y: 0,
    scale: 1,
    rotation: 0,
    opacity: 1,
    volume: 1,
    flipH: false,
    flipV: false,
    crop: { l: 0, t: 0, r: 0, b: 0 },
    effects: [],
    color: defaultColor(),
    audio: defaultAudio(),
    chroma: defaultChroma(),
    mask: defaultMask(),
    kf: {},
    ...p,
  };
}

export function newTrack(kind: TrackKind, name: string): Track {
  return { id: uid(), name, kind, locked: false, hidden: false, volume: 1, pan: 0 };
}

export function newProject(
  name = "Projeto sem título",
  width = 1920,
  height = 1080,
  fps = 30,
): Project {
  return {
    id: uid(),
    name,
    width,
    height,
    fps,
    background: "#000000",
    tracks: [
      newTrack("text", "Texto 1"),
      newTrack("video", "Vídeo 2"),
      newTrack("video", "Vídeo 1"),
      newTrack("audio", "Áudio 1"),
      newTrack("audio", "Áudio 2"),
    ],
    clips: [],
    markers: [],
    luts: {},
  };
}

export const PROJECT_TEMPLATES = [
  { id: "yt", name: "YouTube 16:9 · 1080p · 30fps", w: 1920, h: 1080, fps: 30 },
  { id: "yt4k", name: "4K 16:9 · 2160p · 30fps", w: 3840, h: 2160, fps: 30 },
  { id: "reels", name: "Reels / TikTok 9:16 · 1080×1920", w: 1080, h: 1920, fps: 30 },
  { id: "square", name: "Feed 1:1 · 1080×1080", w: 1080, h: 1080, fps: 30 },
  { id: "classic", name: "Clássico 4:3 · 1440×1080", w: 1440, h: 1080, fps: 25 },
  { id: "cine", name: "Cinema 21:9 · 2560×1080 · 24fps", w: 2560, h: 1080, fps: 24 },
  { id: "hfr", name: "Alta taxa 1080p · 60fps", w: 1920, h: 1080, fps: 60 },
];

export const projectDuration = (p: Project) =>
  p.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
