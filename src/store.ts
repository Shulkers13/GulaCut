import { create } from "zustand";
import type { Clip, HistEntry, MediaItem, Project } from "./types";
import { newProject } from "./lib/defaults";

export type LeftTab = "media" | "effects" | "transitions" | "text" | "subs" | "tools";
export type RightTab = "props" | "color" | "audio" | "fx" | "anim" | "mixer" | "history";
export type DialogId =
  | "export"
  | "shortcuts"
  | "tutorial"
  | "palette"
  | "settings"
  | "versions"
  | "recover"
  | "new"
  | "about"
  | null;

export interface Layout {
  left: number;
  right: number;
  timeline: number;
  swap: boolean;
}

export const DEFAULT_LAYOUT: Layout = { left: 320, right: 340, timeline: 300, swap: false };

export interface Toast {
  msg: string;
  kind: "info" | "error" | "ok";
  id: number;
}

export interface State {
  project: Project;
  past: HistEntry[];
  future: HistEntry[];
  lastKey: string;
  lastTime: number;
  media: MediaItem[];
  selection: string[];
  playhead: number;
  playing: boolean;
  loop: boolean;
  pps: number;
  snap: boolean;
  ripple: boolean;
  inPoint: number | null;
  outPoint: number | null;
  clipboard: Clip[];
  theme: "dark" | "light";
  lang: "pt" | "en";
  previewScale: number;
  compare: boolean;
  dirty: boolean;
  fileName: string;
  layout: Layout;
  workspace: string;
  leftTab: LeftTab;
  rightTab: RightTab;
  toast: Toast | null;
  dialog: DialogId;
  shortcuts: Record<string, string>;
  stats: { fps: number; ms: number; dropped: number };
  busy: string | null;
  progress: number;
  mediaVersion: number;
}

const ls = <T,>(key: string, def: T): T => {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : def;
  } catch {
    return def;
  }
};

export const useStore = create<State>(() => ({
  project: newProject(),
  past: [],
  future: [],
  lastKey: "",
  lastTime: 0,
  media: [],
  selection: [],
  playhead: 0,
  playing: false,
  loop: false,
  pps: 60,
  snap: true,
  ripple: false,
  inPoint: null,
  outPoint: null,
  clipboard: [],
  theme: ls<"dark" | "light">("cf:theme", "dark"),
  lang: ls<"pt" | "en">("cf:lang", "pt"),
  previewScale: ls("cf:pscale", 0.5),
  compare: false,
  dirty: false,
  fileName: "",
  layout: ls("cf:layout", DEFAULT_LAYOUT),
  workspace: ls("cf:workspace", "Edição"),
  leftTab: "media",
  rightTab: "props",
  toast: null,
  dialog: null,
  shortcuts: ls("cf:shortcuts", {}),
  stats: { fps: 0, ms: 0, dropped: 0 },
  busy: null,
  progress: 0,
  mediaVersion: 0,
}));

export const getState = () => useStore.getState();
export const setState = useStore.setState;

export const selectedClips = (s: State) => s.project.clips.filter((c) => s.selection.includes(c.id));
