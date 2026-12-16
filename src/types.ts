export type MediaKind = "video" | "image" | "audio";
export type ClipType = "video" | "image" | "audio" | "text" | "shape";
export type TrackKind = "video" | "audio" | "text";
export type Ease = "linear" | "in" | "out" | "inout" | "smooth" | "hold";
export type KfProp = "x" | "y" | "scale" | "rotation" | "opacity" | "volume";
export type Dir = "left" | "right" | "up" | "down";

export interface MediaItem {
  id: string;
  name: string;
  kind: MediaKind;
  duration: number;
  width: number;
  height: number;
  size: number;
  favorite: boolean;
  tag: string;
  folder: string;
  thumb?: string;
  missing?: boolean;
  /** runtime only */
  url?: string;
  /** Persisted local source path, available in the Windows desktop app. */
  nativePath?: string;
  /** Internal path inside a portable .gcpkg bundle. */
  bundlePath?: string;
  file?: File;
  peaks?: Float32Array;
}

export interface Keyframe {
  t: number;
  v: number;
  ease: Ease;
}

export interface EffectInst {
  id: string;
  type: string;
  params: Record<string, number>;
  enabled: boolean;
}

export interface Transition {
  type: string;
  duration: number;
  dir: Dir;
  intensity: number;
}

export interface ColorParams {
  brightness: number;
  contrast: number;
  saturation: number;
  exposure: number;
  temperature: number;
  tint: number;
  hue: number;
  shadows: number;
  highlights: number;
  whites: number;
  blacks: number;
  lift: [number, number];
  gamma: [number, number];
  gain: [number, number];
  curves: { m: number[]; r: number[]; g: number[]; b: number[] };
  lutId: string;
  lutAmount: number;
}

export interface AudioParams {
  fadeIn: number;
  fadeOut: number;
  pan: number;
  eqLow: number;
  eqMid: number;
  eqHigh: number;
  comp: number;
  limiter: boolean;
  reverb: number;
  echo: number;
  denoise: boolean;
  keepPitch: boolean;
  gainDb: number;
}

export interface TextParams {
  content: string;
  font: string;
  size: number;
  color: string;
  strokeColor: string;
  strokeWidth: number;
  shadow: boolean;
  shadowColor: string;
  align: "left" | "center" | "right";
  bold: boolean;
  italic: boolean;
  spacing: number;
  bgColor: string;
  bgOpacity: number;
  typewriter: boolean;
  subtitle: boolean;
}

export type ShapeKind = "rect" | "ellipse" | "triangle" | "star" | "arrow" | "line";
export interface ShapeParams {
  kind: ShapeKind;
  fill: string;
  stroke: string;
  strokeWidth: number;
  w: number;
  h: number;
}

export interface ChromaParams {
  enabled: boolean;
  color: string;
  similarity: number;
  smooth: number;
  spill: number;
}

export interface MaskParams {
  enabled: boolean;
  shape: "rect" | "ellipse";
  x: number;
  y: number;
  w: number;
  h: number;
  feather: number;
  invert: boolean;
}

export interface Clip {
  id: string;
  trackId: string;
  type: ClipType;
  mediaId?: string;
  label: string;
  start: number;
  duration: number;
  inPoint: number;
  speed: number;
  group?: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  volume: number;
  flipH: boolean;
  flipV: boolean;
  crop: { l: number; t: number; r: number; b: number };
  transIn?: Transition;
  transOut?: Transition;
  effects: EffectInst[];
  color: ColorParams;
  audio: AudioParams;
  chroma: ChromaParams;
  mask: MaskParams;
  text?: TextParams;
  shape?: ShapeParams;
  kf: Partial<Record<KfProp, Keyframe[]>>;
}

export interface Track {
  id: string;
  name: string;
  kind: TrackKind;
  locked: boolean;
  hidden: boolean;
  volume: number;
  pan: number;
}

export interface Marker {
  id: string;
  t: number;
  label: string;
}

export interface Lut {
  name: string;
  size: number;
  data: number[];
}

export interface Project {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  background: string;
  tracks: Track[];
  clips: Clip[];
  markers: Marker[];
  luts: Record<string, Lut>;
}

export interface HistEntry {
  label: string;
  project: Project;
}
