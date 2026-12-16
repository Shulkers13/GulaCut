import type { EffectInst } from "../types";
import { clamp, mulberry32 } from "../lib/util";

export interface FxEnv {
  work: HTMLCanvasElement;
  wctx: CanvasRenderingContext2D;
  tmp: HTMLCanvasElement;
  tctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  t: number;
  k: number;
}

function copyToTmp(e: FxEnv) {
  e.tctx.globalCompositeOperation = "source-over";
  e.tctx.globalAlpha = 1;
  e.tctx.filter = "none";
  e.tctx.clearRect(0, 0, e.w, e.h);
  e.tctx.drawImage(e.work, 0, 0);
}

export function applyFilter(e: FxEnv, filter: string) {
  if (!filter || filter === "none") return;
  e.tctx.globalCompositeOperation = "source-over";
  e.tctx.globalAlpha = 1;
  e.tctx.clearRect(0, 0, e.w, e.h);
  e.tctx.filter = filter;
  e.tctx.drawImage(e.work, 0, 0);
  e.tctx.filter = "none";
  e.wctx.globalCompositeOperation = "source-over";
  e.wctx.globalAlpha = 1;
  e.wctx.clearRect(0, 0, e.w, e.h);
  e.wctx.drawImage(e.tmp, 0, 0);
}

function filterFor(type: string, p: Record<string, number>, k: number): string | null {
  switch (type) {
    case "blur":
      return `blur(${(p.radius * k).toFixed(2)}px)`;
    case "brightness":
      return `brightness(${p.amount})`;
    case "contrast":
      return `contrast(${p.amount})`;
    case "saturation":
      return `saturate(${p.amount})`;
    case "exposure":
      return `brightness(${Math.pow(2, p.ev).toFixed(3)})`;
    case "bw":
      return `grayscale(${p.amount})`;
    case "sepia":
      return `sepia(${p.amount})`;
    case "invert":
      return `invert(${p.amount})`;
    default:
      return null;
  }
}

const vignette = (e: FxEnv, amount: number, size: number) => {
  const r = Math.hypot(e.w, e.h) / 2;
  const g = e.wctx.createRadialGradient(e.w / 2, e.h / 2, r * size * 0.4, e.w / 2, e.h / 2, r * (size * 0.4 + 0.6));
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(0,0,0,${clamp(amount, 0, 1)})`);
  e.wctx.save();
  e.wctx.globalCompositeOperation = "source-atop";
  e.wctx.fillStyle = g;
  e.wctx.fillRect(0, 0, e.w, e.h);
  e.wctx.restore();
};

let noiseCanvas: HTMLCanvasElement | null = null;
const grain = (e: FxEnv, amount: number, size: number) => {
  if (!noiseCanvas) {
    noiseCanvas = document.createElement("canvas");
    noiseCanvas.width = noiseCanvas.height = 256;
  }
  const nctx = noiseCanvas.getContext("2d")!;
  const id = nctx.createImageData(256, 256);
  for (let i = 0; i < id.data.length; i += 4) {
    const v = (Math.random() * 255) | 0;
    id.data[i] = id.data[i + 1] = id.data[i + 2] = v;
    id.data[i + 3] = 255;
  }
  nctx.putImageData(id, 0, 0);
  const pat = e.wctx.createPattern(noiseCanvas, "repeat");
  if (!pat) return;
  const s = Math.max(1, size * e.k);
  e.wctx.save();
  e.wctx.globalCompositeOperation = "source-atop";
  e.wctx.globalAlpha = clamp(amount, 0, 1) * 0.55;
  e.wctx.translate(-Math.random() * 256, -Math.random() * 256);
  e.wctx.scale(s, s);
  e.wctx.fillStyle = pat;
  e.wctx.fillRect(0, 0, e.w / s + 256, e.h / s + 256);
  e.wctx.restore();
};

const scanlines = (e: FxEnv, alpha: number, step = 3) => {
  e.wctx.save();
  e.wctx.globalCompositeOperation = "source-atop";
  e.wctx.fillStyle = `rgba(0,0,0,${alpha})`;
  const s = Math.max(2, step * e.k);
  for (let y = 0; y < e.h; y += s) e.wctx.fillRect(0, y, e.w, Math.max(1, s / 2.5));
  e.wctx.restore();
};

function rgbSplit(e: FxEnv, dx: number, dy: number) {
  dx = Math.round(dx);
  dy = Math.round(dy);
  if (dx === 0 && dy === 0) return;
  const { w, h } = e;
  const src = e.wctx.getImageData(0, 0, w, h);
  const out = e.wctx.createImageData(w, h);
  const s = src.data;
  const o = out.data;
  for (let y = 0; y < h; y++) {
    const yr = clamp(y + dy, 0, h - 1);
    const yb = clamp(y - dy, 0, h - 1);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const xr = clamp(x + dx, 0, w - 1);
      const xb = clamp(x - dx, 0, w - 1);
      o[i] = s[(yr * w + xr) * 4];
      o[i + 1] = s[i + 1];
      o[i + 2] = s[(yb * w + xb) * 4 + 2];
      o[i + 3] = Math.max(s[i + 3], s[(yr * w + xr) * 4 + 3], s[(yb * w + xb) * 4 + 3]);
    }
  }
  e.wctx.putImageData(out, 0, 0);
}

function sliceShift(e: FxEnv, rng: () => number, n: number, maxShift: number, maxH: number) {
  copyToTmp(e);
  for (let i = 0; i < n; i++) {
    const y = Math.floor(rng() * e.h);
    const hh = Math.max(2, Math.floor(rng() * maxH));
    const dx = (rng() - 0.5) * 2 * maxShift;
    e.wctx.clearRect(0, y, e.w, hh);
    e.wctx.drawImage(e.tmp, 0, y, e.w, hh, dx, y, e.w, hh);
  }
}

function sharpen(e: FxEnv, amount: number) {
  const { w, h } = e;
  const img = e.wctx.getImageData(0, 0, w, h);
  const s = new Uint8ClampedArray(img.data);
  const d = img.data;
  const a = amount;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const v = s[i + c] * (1 + 4 * a) - a * (s[i + c - 4] + s[i + c + 4] + s[i + c - w * 4] + s[i + c + w * 4]);
        d[i + c] = v;
      }
    }
  }
  e.wctx.putImageData(img, 0, 0);
}

function pixelMap(e: FxEnv, fn: (d: Uint8ClampedArray, i: number, x: number, y: number) => void) {
  const img = e.wctx.getImageData(0, 0, e.w, e.h);
  const d = img.data;
  for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) fn(d, (y * e.w + x) * 4, x, y);
  e.wctx.putImageData(img, 0, 0);
}

function runOne(e: FxEnv, type: string, p: Record<string, number>) {
  const { w, h, k, t } = e;
  const ctx = e.wctx;
  switch (type) {
    case "sharpen":
      sharpen(e, p.amount);
      break;
    case "noise": {
      const a = p.amount * 120;
      pixelMap(e, (d, i) => {
        const n = (Math.random() - 0.5) * a;
        d[i] += n;
        d[i + 1] += n;
        d[i + 2] += n;
      });
      break;
    }
    case "vignette":
      vignette(e, p.amount, p.size);
      break;
    case "grain":
      grain(e, p.amount, p.size);
      break;
    case "temperature": {
      const a = p.amount * 35;
      pixelMap(e, (d, i) => {
        d[i] += a;
        d[i + 2] -= a;
      });
      break;
    }
    case "glitch": {
      const rng = mulberry32(Math.floor(t * p.rate) * 7919 + 13);
      sliceShift(e, rng, 3 + Math.floor(p.amount * 12), p.amount * 90 * k, 50 * k * (0.4 + p.amount));
      rgbSplit(e, p.amount * 14 * k * (rng() > 0.4 ? 1 : 0.2), 0);
      break;
    }
    case "vhs": {
      const a = p.amount;
      applyFilter(e, `blur(${(0.7 * k).toFixed(2)}px) saturate(${1 + a * 0.4}) contrast(${1 + a * 0.15})`);
      const rng = mulberry32(Math.floor(t * 24) * 31 + 5);
      const bandY = ((t * 0.35) % 1) * h;
      copyToTmp(e);
      const bh = 26 * k;
      ctx.clearRect(0, bandY, w, bh);
      ctx.drawImage(e.tmp, 0, bandY, w, bh, (rng() - 0.5) * 40 * a * k, bandY, w, bh);
      rgbSplit(e, 4 * a * k, 0);
      ctx.save();
      ctx.globalCompositeOperation = "source-atop";
      for (let i = 0; i < 14; i++) {
        ctx.fillStyle = `rgba(255,255,255,${rng() * 0.35 * a})`;
        ctx.fillRect(rng() * w, bandY + rng() * bh, rng() * 200 * k, Math.max(1, k));
      }
      ctx.restore();
      scanlines(e, 0.18 * a, 3);
      grain(e, 0.25 * a, 1.5);
      break;
    }
    case "rgbsplit": {
      const ang = (p.angle * Math.PI) / 180;
      rgbSplit(e, Math.cos(ang) * p.offset * k, Math.sin(ang) * p.offset * k);
      break;
    }
    case "chromab": {
      const src = ctx.getImageData(0, 0, w, h);
      const out = ctx.createImageData(w, h);
      const s = src.data;
      const o = out.data;
      const cx = w / 2;
      const cy = h / 2;
      const ar = 1 + p.amount;
      const ab = 1 - p.amount;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const xr = clamp(Math.round(cx + (x - cx) * ar), 0, w - 1);
          const yr = clamp(Math.round(cy + (y - cy) * ar), 0, h - 1);
          const xb = clamp(Math.round(cx + (x - cx) * ab), 0, w - 1);
          const yb = clamp(Math.round(cy + (y - cy) * ab), 0, h - 1);
          o[i] = s[(yr * w + xr) * 4];
          o[i + 1] = s[i + 1];
          o[i + 2] = s[(yb * w + xb) * 4 + 2];
          o[i + 3] = s[i + 3];
        }
      }
      ctx.putImageData(out, 0, 0);
      break;
    }
    case "motionblur": {
      copyToTmp(e);
      const n = 10;
      const ang = (p.angle * Math.PI) / 180;
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < n; i++) {
        const o = (i / (n - 1) - 0.5) * p.length * k;
        ctx.globalAlpha = 1 / (i + 1);
        ctx.drawImage(e.tmp, Math.cos(ang) * o, Math.sin(ang) * o);
      }
      ctx.globalAlpha = 1;
      break;
    }
    case "glow": {
      e.tctx.clearRect(0, 0, w, h);
      e.tctx.filter = `blur(${(p.radius * k).toFixed(1)}px) brightness(1.5) contrast(1.2)`;
      e.tctx.drawImage(e.work, 0, 0);
      e.tctx.filter = "none";
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = clamp(p.amount, 0, 1);
      ctx.drawImage(e.tmp, 0, 0);
      if (p.amount > 1) {
        ctx.globalAlpha = p.amount - 1;
        ctx.drawImage(e.tmp, 0, 0);
      }
      ctx.restore();
      break;
    }
    case "bloom": {
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      const th = p.threshold * 255;
      for (let i = 0; i < d.length; i += 4) {
        const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        const f = l > th ? (l - th) / Math.max(1, 255 - th) : 0;
        d[i] *= f;
        d[i + 1] *= f;
        d[i + 2] *= f;
      }
      e.tctx.clearRect(0, 0, w, h);
      e.tctx.putImageData(img, 0, 0);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = clamp(p.amount, 0, 1);
      ctx.filter = `blur(${(14 * k).toFixed(1)}px)`;
      ctx.drawImage(e.tmp, 0, 0);
      ctx.restore();
      break;
    }
    case "pixelate": {
      const s = Math.max(2, p.size * k);
      const sw = Math.max(1, Math.ceil(w / s));
      const sh = Math.max(1, Math.ceil(h / s));
      e.tctx.clearRect(0, 0, w, h);
      e.tctx.drawImage(e.work, 0, 0, w, h, 0, 0, sw, sh);
      ctx.clearRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(e.tmp, 0, 0, sw, sh, 0, 0, sw * s, sh * s);
      ctx.imageSmoothingEnabled = true;
      break;
    }
    case "distort": {
      const src = ctx.getImageData(0, 0, w, h);
      const out = ctx.createImageData(w, h);
      const s = src.data;
      const o = out.data;
      const cx = w / 2;
      const cy = h / 2;
      const R = Math.hypot(cx, cy);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx;
          const dy = y - cy;
          const r = Math.hypot(dx, dy) / R;
          const f = 1 + p.amount * r * r * 0.6;
          const sx = Math.round(cx + dx * f);
          const sy = Math.round(cy + dy * f);
          const i = (y * w + x) * 4;
          if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
            const j = (sy * w + sx) * 4;
            o[i] = s[j];
            o[i + 1] = s[j + 1];
            o[i + 2] = s[j + 2];
            o[i + 3] = s[j + 3];
          }
        }
      }
      ctx.putImageData(out, 0, 0);
      break;
    }
    case "wave": {
      copyToTmp(e);
      ctx.clearRect(0, 0, w, h);
      const step = Math.max(2, Math.round(2 * k));
      for (let y = 0; y < h; y += step) {
        const dx = Math.sin((y / h) * p.freq * Math.PI * 2 + t * p.speed) * p.amp * k;
        ctx.drawImage(e.tmp, 0, y, w, step, dx, y, w, step);
      }
      break;
    }
    case "oldfilm": {
      const a = p.amount;
      const rng = mulberry32(Math.floor(t * 18) * 101 + 3);
      applyFilter(e, `sepia(${0.8 * a}) contrast(${1 + 0.15 * a}) brightness(${(0.95 + rng() * 0.1 * a).toFixed(3)})`);
      vignette(e, 0.6 * a, 0.7);
      grain(e, 0.5 * a, 1.5);
      ctx.save();
      ctx.globalCompositeOperation = "source-atop";
      for (let i = 0; i < 3; i++) {
        if (rng() < 0.5 * a) {
          ctx.fillStyle = `rgba(255,255,255,${0.25 + rng() * 0.4})`;
          ctx.fillRect(rng() * w, 0, Math.max(1, k), h);
        }
      }
      for (let i = 0; i < 8 * a; i++) {
        ctx.fillStyle = `rgba(20,20,20,${0.5 * rng()})`;
        ctx.beginPath();
        ctx.arc(rng() * w, rng() * h, rng() * 3 * k + 0.5, 0, 7);
        ctx.fill();
      }
      ctx.restore();
      break;
    }
    case "cinematic": {
      const a = p.amount;
      pixelMap(e, (d, i) => {
        const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
        d[i] += a * 30 * (l - 0.35);
        d[i + 1] += a * 4 * (l - 0.5);
        d[i + 2] += a * 30 * (0.55 - l);
      });
      applyFilter(e, `contrast(${1 + 0.15 * a}) saturate(${1 + 0.1 * a})`);
      vignette(e, 0.45 * a, 0.8);
      const bh = (h * p.bars) / 100;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, bh);
      ctx.fillRect(0, h - bh, w, bh);
      break;
    }
    case "tv": {
      const a = p.amount;
      rgbSplit(e, 2.5 * a * k, 0);
      scanlines(e, 0.3 * a, 3);
      vignette(e, 0.7 * a, 0.65);
      const by = ((t * 0.2) % 1.2) * h - 0.1 * h;
      const g = ctx.createLinearGradient(0, by, 0, by + 80 * k);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(0.5, `rgba(255,255,255,${0.08 * a})`);
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.save();
      ctx.globalCompositeOperation = "source-atop";
      ctx.fillStyle = g;
      ctx.fillRect(0, by, w, 80 * k);
      ctx.restore();
      grain(e, 0.2 * a, 1);
      break;
    }
    case "digifail": {
      const rng = mulberry32(Math.floor(t * 8) * 57 + 11);
      copyToTmp(e);
      const n = 3 + Math.floor(p.amount * 14);
      for (let i = 0; i < n; i++) {
        const bw = (0.05 + rng() * 0.3) * w;
        const bh = (0.02 + rng() * 0.12) * h;
        const sx = rng() * (w - bw);
        const sy = rng() * (h - bh);
        const dx = rng() * (w - bw);
        const dy = rng() * (h - bh);
        ctx.drawImage(e.tmp, sx, sy, bw, bh, dx, dy, bw, bh);
        if (rng() < 0.35) {
          ctx.save();
          ctx.globalCompositeOperation = "source-atop";
          ctx.fillStyle = `rgba(${rng() < 0.5 ? 255 : 0},${rng() < 0.5 ? 255 : 0},${rng() < 0.5 ? 255 : 0},0.35)`;
          ctx.fillRect(dx, dy, bw, bh);
          ctx.restore();
        }
      }
      if (rng() < p.amount) rgbSplit(e, 10 * p.amount * k, 3 * k);
      break;
    }
    case "mirror": {
      copyToTmp(e);
      ctx.save();
      if (p.mode < 0.5) {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(e.tmp, 0, 0, w / 2, h, 0, 0, w / 2, h);
      } else {
        ctx.translate(0, h);
        ctx.scale(1, -1);
        ctx.drawImage(e.tmp, 0, 0, w, h / 2, 0, 0, w, h / 2);
      }
      ctx.restore();
      break;
    }
  }
}

/** Run an ordered stack of effects, merging consecutive CSS-filter effects into a single pass. */
export function runEffects(e: FxEnv, effects: EffectInst[], leadFilter: string) {
  let acc = leadFilter;
  const flush = () => {
    if (acc.trim()) applyFilter(e, acc.trim());
    acc = "";
  };
  for (const fx of effects) {
    if (!fx.enabled) continue;
    const f = filterFor(fx.type, fx.params, e.k);
    if (f) {
      acc += " " + f;
      continue;
    }
    flush();
    runOne(e, fx.type, fx.params);
  }
  flush();
}

export { runOne as runSingleEffect };
