import type { Clip, Dir, KfProp, Project, Transition } from "../types";
import { applyEase, clamp, evalKeyframes } from "../lib/util";
import { applyChroma, applyGradeLut, applyLut3D, gradeFilter, needsLut } from "./grade";
import { runEffects, runSingleEffect, type FxEnv } from "./fx";

export interface Source {
  el: CanvasImageSource;
  w: number;
  h: number;
}
export type SourceProvider = (clip: Clip) => Source | null;

export interface RenderOpts {
  /** Render this clip without colour grade / effects (used by before/after compare). */
  bypassClipId?: string;
}

const mk = () => {
  const c = document.createElement("canvas");
  return { c, x: c.getContext("2d", { willReadFrequently: true })! };
};
const WORK = mk();
const TMP = mk();
const MASK = mk();
const CMP = mk();

function fit(cv: { c: HTMLCanvasElement }, w: number, h: number) {
  if (cv.c.width !== w || cv.c.height !== h) {
    cv.c.width = w;
    cv.c.height = h;
  }
}

export const clipProp = (clip: Clip, key: KfProp, rel: number): number => {
  const kfs = clip.kf[key];
  const base = key === "x" || key === "y" || key === "scale" || key === "rotation" || key === "opacity" || key === "volume" ? clip[key] : 0;
  return kfs && kfs.length ? evalKeyframes(kfs, rel, base) : base;
};

interface TState {
  alpha: number;
  dx: number;
  dy: number;
  scale: number;
  rot: number;
  blur: number;
  glitch: number;
  overlays: { kind: "solid" | "radial"; color: string; alpha: number }[];
  wipe?: { x0: number; y0: number; x1: number; y1: number };
}

const DIRV: Record<Dir, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

function applyTransition(s: TState, tr: Transition, a: number, isOut: boolean, W: number, H: number) {
  a = clamp(a, 0, 1);
  if (a >= 1) return;
  const e = applyEase("smooth", a);
  const I = tr.intensity;
  const v = DIRV[tr.dir];
  const sgn = isOut ? 1 : -1;
  switch (tr.type) {
    case "fade":
      s.alpha *= a;
      break;
    case "dissolve":
      s.alpha *= e;
      s.blur += (1 - a) * 6 * I;
      break;
    case "dip":
      s.overlays.push({ kind: "solid", color: "0,0,0", alpha: (1 - a) * Math.min(1, I) });
      break;
    case "zoom":
      s.scale *= 1 - (1 - e) * 0.6 * I;
      s.alpha *= a;
      break;
    case "zoomout":
      s.scale *= 1 + (1 - e) * 0.8 * I;
      s.alpha *= a;
      break;
    case "slide":
      s.dx += sgn * v[0] * (1 - e) * W * I;
      s.dy += sgn * v[1] * (1 - e) * H * I;
      break;
    case "wipe": {
      const [vx, vy] = v;
      if (vx !== 0) {
        const anchoredRight = vx < 0 !== isOut;
        s.wipe = anchoredRight
          ? { x0: W * (1 - a), y0: 0, x1: W, y1: H }
          : { x0: 0, y0: 0, x1: W * a, y1: H };
      } else {
        const anchoredBottom = vy < 0 !== isOut;
        s.wipe = anchoredBottom
          ? { x0: 0, y0: H * (1 - a), x1: W, y1: H }
          : { x0: 0, y0: 0, x1: W, y1: H * a };
      }
      break;
    }
    case "spin":
      s.rot += (isOut ? 1 : -1) * (1 - e) * 180 * I;
      s.scale *= 1 - (1 - e) * 0.5;
      s.alpha *= a;
      break;
    case "blur":
      s.blur += (1 - a) * 40 * I;
      s.alpha *= Math.min(1, a * 1.5);
      break;
    case "glitch":
      s.glitch = Math.max(s.glitch, (1 - a) * I);
      s.alpha *= Math.min(1, a * 4);
      break;
    case "flash":
      s.alpha *= Math.min(1, a / 0.35);
      s.overlays.push({ kind: "solid", color: "255,255,255", alpha: (1 - a) * Math.min(1, I) });
      break;
    case "light":
      s.alpha *= Math.min(1, a * 1.3);
      s.overlays.push({ kind: "radial", color: "255,170,70", alpha: (1 - a) * Math.min(1, I) });
      break;
    case "cinezoom":
      s.scale *= 1 + (1 - e) * 0.25 * I;
      s.blur += (1 - e) * 14 * I;
      s.alpha *= a;
      break;
    case "cinelens":
      s.scale *= 1 + (1 - e) * 0.1 * I;
      s.blur += (1 - e) * 5 * I;
      s.alpha *= a;
      s.overlays.push({ kind: "radial", color: "255,220,160", alpha: (1 - a) * 0.8 * Math.min(1, I) });
      break;
    case "custom":
      s.dx += sgn * v[0] * (1 - e) * W * 0.5 * I;
      s.dy += sgn * v[1] * (1 - e) * H * 0.5 * I;
      s.rot += (isOut ? 1 : -1) * (1 - e) * 45 * I;
      s.scale *= 1 - (1 - e) * 0.3 * I;
      s.blur += (1 - e) * 8 * I;
      s.alpha *= a;
      break;
  }
}

function drawShapePath(ctx: CanvasRenderingContext2D, kind: string, w: number, h: number) {
  ctx.beginPath();
  switch (kind) {
    case "ellipse":
      ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
      break;
    case "triangle":
      ctx.moveTo(0, -h / 2);
      ctx.lineTo(w / 2, h / 2);
      ctx.lineTo(-w / 2, h / 2);
      ctx.closePath();
      break;
    case "star": {
      const R = Math.min(w, h) / 2;
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? R : R * 0.42;
        const a = (Math.PI / 5) * i - Math.PI / 2;
        const px = Math.cos(a) * r * (w / Math.min(w, h));
        const py = Math.sin(a) * r * (h / Math.min(w, h));
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      break;
    }
    case "arrow": {
      const bh = h * 0.35;
      const hw = w * 0.35;
      ctx.moveTo(-w / 2, -bh / 2);
      ctx.lineTo(w / 2 - hw, -bh / 2);
      ctx.lineTo(w / 2 - hw, -h / 2);
      ctx.lineTo(w / 2, 0);
      ctx.lineTo(w / 2 - hw, h / 2);
      ctx.lineTo(w / 2 - hw, bh / 2);
      ctx.lineTo(-w / 2, bh / 2);
      ctx.closePath();
      break;
    }
    case "line":
      ctx.rect(-w / 2, -Math.max(2, h * 0.02), w, Math.max(4, h * 0.04));
      break;
    default:
      ctx.rect(-w / 2, -h / 2, w, h);
  }
}

function drawText(ctx: CanvasRenderingContext2D, clip: Clip, rel: number, k: number, W: number, H: number) {
  const tx = clip.text!;
  let content = tx.content;
  if (tx.typewriter) {
    const prog = clamp(rel / Math.min(Math.max(0.3, clip.duration * 0.6), 3), 0, 1);
    content = content.slice(0, Math.ceil(content.length * prog));
  }
  const fs = tx.size * k;
  ctx.save();
  ctx.font = `${tx.italic ? "italic " : ""}${tx.bold ? "700" : "400"} ${fs}px ${tx.font}`;
  try {
    (ctx as unknown as { letterSpacing: string }).letterSpacing = `${tx.spacing * k}px`;
  } catch {
    /* unsupported */
  }
  ctx.textBaseline = "middle";
  ctx.textAlign = tx.align;
  const lines = content.split("\n");
  const lh = fs * 1.2;
  const maxW = Math.max(1, ...lines.map((l) => ctx.measureText(l).width));
  const ax = tx.align === "center" ? W / 2 : tx.align === "left" ? W / 2 - maxW / 2 : W / 2 + maxW / 2;
  const top = H / 2 - (lines.length * lh) / 2;
  if (tx.bgOpacity > 0) {
    ctx.save();
    ctx.globalAlpha = tx.bgOpacity;
    ctx.fillStyle = tx.bgColor;
    const pad = fs * 0.3;
    ctx.fillRect(W / 2 - maxW / 2 - pad, top - pad * 0.5, maxW + pad * 2, lines.length * lh + pad);
    ctx.restore();
  }
  if (tx.shadow) {
    ctx.shadowColor = tx.shadowColor;
    ctx.shadowBlur = 10 * k;
    ctx.shadowOffsetX = 3 * k;
    ctx.shadowOffsetY = 3 * k;
  }
  lines.forEach((l, i) => {
    const y = top + lh * i + lh / 2;
    if (tx.strokeWidth > 0) {
      ctx.lineWidth = tx.strokeWidth * k;
      ctx.lineJoin = "round";
      ctx.strokeStyle = tx.strokeColor;
      ctx.strokeText(l, ax, y);
    }
    ctx.fillStyle = tx.color;
    ctx.fillText(l, ax, y);
  });
  ctx.restore();
}

function drawShape(ctx: CanvasRenderingContext2D, clip: Clip, k: number, W: number, H: number) {
  const s = clip.shape!;
  ctx.save();
  ctx.translate(W / 2, H / 2);
  drawShapePath(ctx, s.kind, s.w * k, s.h * k);
  ctx.fillStyle = s.fill;
  ctx.fill();
  if (s.strokeWidth > 0) {
    ctx.lineWidth = s.strokeWidth * k;
    ctx.strokeStyle = s.stroke;
    ctx.lineJoin = "round";
    ctx.stroke();
  }
  ctx.restore();
}

export interface Pools {
  work: HTMLCanvasElement;
}

/** Last prepared (pre-effects) frame of each clip — used by automatic colour correction. */
export function renderFrame(
  canvas: HTMLCanvasElement,
  project: Project,
  t: number,
  getSource: SourceProvider,
  opts: RenderOpts = {},
) {
  const ctx = canvas.getContext("2d", { alpha: false })!;
  const W = canvas.width;
  const H = canvas.height;
  const k = W / project.width;
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.filter = "none";
  ctx.fillStyle = project.background;
  ctx.fillRect(0, 0, W, H);
  fit(WORK, W, H);
  fit(TMP, W, H);
  fit(MASK, W, H);

  for (let ti = project.tracks.length - 1; ti >= 0; ti--) {
    const track = project.tracks[ti];
    if (track.hidden || track.kind === "audio") continue;
    const clips = project.clips
      .filter((c) => c.trackId === track.id && c.type !== "audio" && t >= c.start && t < c.start + c.duration)
      .sort((a, b) => a.start - b.start);
    for (const clip of clips) drawClip(ctx, project, clip, t, k, W, H, getSource, opts);
  }
}

function drawClip(
  ctx: CanvasRenderingContext2D,
  project: Project,
  clip: Clip,
  t: number,
  k: number,
  W: number,
  H: number,
  getSource: SourceProvider,
  opts: RenderOpts,
) {
  const rel = t - clip.start;
  const wctx = WORK.x;
  wctx.setTransform(1, 0, 0, 1, 0, 0);
  wctx.globalAlpha = 1;
  wctx.globalCompositeOperation = "source-over";
  wctx.filter = "none";
  wctx.clearRect(0, 0, W, H);

  // 1. source
  if (clip.type === "video" || clip.type === "image") {
    const src = getSource(clip);
    if (!src || !src.w || !src.h) return;
    const c = clip.crop;
    const sw = src.w * (1 - c.l - c.r);
    const sh = src.h * (1 - c.t - c.b);
    if (sw <= 1 || sh <= 1) return;
    const s = Math.min(W / sw, H / sh);
    try {
      wctx.drawImage(src.el, src.w * c.l, src.h * c.t, sw, sh, (W - sw * s) / 2, (H - sh * s) / 2, sw * s, sh * s);
    } catch {
      return;
    }
  } else if (clip.type === "text") drawText(wctx, clip, rel, k, W, H);
  else if (clip.type === "shape") drawShape(wctx, clip, k, W, H);
  else return;

  const env: FxEnv = { work: WORK.c, wctx, tmp: TMP.c, tctx: TMP.x, w: W, h: H, t, k };
  const bypass = opts.bypassClipId === clip.id;

  // 2. chroma key
  if (clip.chroma.enabled && !bypass) {
    const img = wctx.getImageData(0, 0, W, H);
    applyChroma(img, clip.chroma);
    wctx.putImageData(img, 0, 0);
  }

  // 3. colour grade + effects
  if (!bypass) {
    const lead = gradeFilter(clip.color);
    const lut = needsLut(clip.color);
    const lut3 = clip.color.lutId ? project.luts[clip.color.lutId] : undefined;
    if (lut || lut3) {
      if (lead) runEffects(env, [], lead);
      const img = wctx.getImageData(0, 0, W, H);
      if (lut) applyGradeLut(img, clip.color);
      if (lut3) applyLut3D(img, lut3, clip.color.lutAmount);
      wctx.putImageData(img, 0, 0);
      runEffects(env, clip.effects, "");
    } else {
      runEffects(env, clip.effects, lead);
    }
  }

  // 4. transitions
  const ts: TState = { alpha: 1, dx: 0, dy: 0, scale: 1, rot: 0, blur: 0, glitch: 0, overlays: [] };
  if (clip.transIn && rel < clip.transIn.duration) applyTransition(ts, clip.transIn, rel / clip.transIn.duration, false, W, H);
  const remain = clip.duration - rel;
  if (clip.transOut && remain < clip.transOut.duration) applyTransition(ts, clip.transOut, remain / clip.transOut.duration, true, W, H);
  if (ts.glitch > 0) runSingleEffect(env, "glitch", { amount: ts.glitch, rate: 14 });
  if (ts.blur > 0.2) {
    const tctx = TMP.x;
    tctx.clearRect(0, 0, W, H);
    tctx.filter = `blur(${(ts.blur * k).toFixed(1)}px)`;
    tctx.drawImage(WORK.c, 0, 0);
    tctx.filter = "none";
    wctx.clearRect(0, 0, W, H);
    wctx.drawImage(TMP.c, 0, 0);
  }

  // 5. mask
  const m = clip.mask;
  if (m.enabled) {
    const mx = MASK.x;
    mx.setTransform(1, 0, 0, 1, 0, 0);
    mx.globalCompositeOperation = "source-over";
    mx.clearRect(0, 0, W, H);
    mx.save();
    if (m.feather > 0) mx.filter = `blur(${(m.feather * Math.min(W, H)).toFixed(1)}px)`;
    mx.fillStyle = "#fff";
    mx.translate(W / 2 + m.x * W, H / 2 + m.y * H);
    drawShapePath(mx, m.shape === "ellipse" ? "ellipse" : "rect", m.w * W, m.h * H);
    mx.fill();
    mx.restore();
    mx.filter = "none";
    wctx.globalCompositeOperation = m.invert ? "destination-out" : "destination-in";
    wctx.drawImage(MASK.c, 0, 0);
    wctx.globalCompositeOperation = "source-over";
  }

  // 6. composite
  const x = clipProp(clip, "x", rel);
  const y = clipProp(clip, "y", rel);
  const sc = clipProp(clip, "scale", rel);
  const rot = clipProp(clip, "rotation", rel);
  const op = clipProp(clip, "opacity", rel);
  ctx.save();
  ctx.globalAlpha = clamp(op * ts.alpha, 0, 1);
  if (ts.wipe) {
    ctx.beginPath();
    ctx.rect(ts.wipe.x0, ts.wipe.y0, ts.wipe.x1 - ts.wipe.x0, ts.wipe.y1 - ts.wipe.y0);
    ctx.clip();
  }
  ctx.translate(W / 2 + x * k + ts.dx, H / 2 + y * k + ts.dy);
  ctx.rotate(((rot + ts.rot) * Math.PI) / 180);
  const s = Math.max(0.001, sc * ts.scale);
  ctx.scale(clip.flipH ? -s : s, clip.flipV ? -s : s);
  ctx.drawImage(WORK.c, -W / 2, -H / 2);
  ctx.restore();

  for (const o of ts.overlays) {
    ctx.save();
    if (o.kind === "solid") {
      ctx.fillStyle = `rgba(${o.color},${clamp(o.alpha, 0, 1)})`;
      ctx.fillRect(0, 0, W, H);
    } else {
      ctx.globalCompositeOperation = "screen";
      const g = ctx.createRadialGradient(W * 0.85, H * 0.15, 0, W * 0.85, H * 0.15, Math.hypot(W, H) * 0.9);
      g.addColorStop(0, `rgba(${o.color},${clamp(o.alpha, 0, 1)})`);
      g.addColorStop(1, `rgba(${o.color},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }
}

/** Render a before/after split: left half = original (without grade/effects) of selected clip. */
export function renderCompare(
  canvas: HTMLCanvasElement,
  project: Project,
  t: number,
  getSource: SourceProvider,
  clipId: string,
) {
  renderFrame(canvas, project, t, getSource);
  fit(CMP, canvas.width, canvas.height);
  renderFrame(CMP.c, project, t, getSource, { bypassClipId: clipId });
  const ctx = canvas.getContext("2d")!;
  const W = canvas.width;
  const H = canvas.height;
  ctx.drawImage(CMP.c, 0, 0, W / 2, H, 0, 0, W / 2, H);
  ctx.fillStyle = "#fff";
  ctx.fillRect(W / 2 - 1, 0, 2, H);
  ctx.font = `${Math.max(12, W / 60)}px sans-serif`;
  ctx.fillStyle = "rgba(0,0,0,.6)";
  ctx.fillRect(8, 8, ctx.measureText("ANTES").width + 16, W / 40 + 8);
  ctx.fillRect(W / 2 + 8, 8, ctx.measureText("DEPOIS").width + 16, W / 40 + 8);
  ctx.fillStyle = "#fff";
  ctx.textBaseline = "top";
  ctx.fillText("ANTES", 16, 12);
  ctx.fillText("DEPOIS", W / 2 + 16, 12);
}
