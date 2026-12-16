import type { ChromaParams, ColorParams, Lut } from "../types";
import { clamp, hexToRgb } from "../lib/util";

/** CSS filter portion of a grade (brightness/contrast/saturation/hue/exposure). */
export function gradeFilter(c: ColorParams): string {
  const parts: string[] = [];
  const b = (1 + c.brightness) * Math.pow(2, c.exposure);
  if (Math.abs(b - 1) > 1e-3) parts.push(`brightness(${b.toFixed(3)})`);
  if (c.contrast !== 0) parts.push(`contrast(${(1 + c.contrast).toFixed(3)})`);
  if (c.saturation !== 0) parts.push(`saturate(${(1 + c.saturation).toFixed(3)})`);
  if (c.hue !== 0) parts.push(`hue-rotate(${c.hue.toFixed(1)}deg)`);
  return parts.join(" ");
}

const isIdentityCurve = (ys: number[]) => ys.every((y, i) => Math.abs(y - i * 0.25) < 1e-3);

export function needsLut(c: ColorParams): boolean {
  return (
    c.temperature !== 0 ||
    c.tint !== 0 ||
    c.shadows !== 0 ||
    c.highlights !== 0 ||
    c.whites !== 0 ||
    c.blacks !== 0 ||
    c.lift.some((v) => v !== 0) ||
    c.gamma.some((v) => v !== 0) ||
    c.gain.some((v) => v !== 0) ||
    !isIdentityCurve(c.curves.m) ||
    !isIdentityCurve(c.curves.r) ||
    !isIdentityCurve(c.curves.g) ||
    !isIdentityCurve(c.curves.b)
  );
}

/** Catmull-Rom through 5 evenly-spaced control values. */
export function curveFn(ys: number[]) {
  const n = ys.length - 1;
  return (x: number) => {
    const f = clamp(x, 0, 1) * n;
    const i = Math.min(n - 1, Math.floor(f));
    const t = f - i;
    const p0 = ys[Math.max(0, i - 1)];
    const p1 = ys[i];
    const p2 = ys[i + 1];
    const p3 = ys[Math.min(n, i + 2)];
    const v =
      0.5 *
      (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
    return clamp(v, 0, 1);
  };
}

const wheelRGB = (w: [number, number]): [number, number, number] => {
  const mag = Math.min(1, Math.hypot(w[0], w[1]));
  const th = Math.atan2(w[1], w[0]);
  return [Math.cos(th) * mag, Math.cos(th - (2 * Math.PI) / 3) * mag, Math.cos(th + (2 * Math.PI) / 3) * mag];
};

export function buildLuts(c: ColorParams): [Uint8Array, Uint8Array, Uint8Array] {
  const luts: [Uint8Array, Uint8Array, Uint8Array] = [new Uint8Array(256), new Uint8Array(256), new Uint8Array(256)];
  const lift = wheelRGB(c.lift);
  const gamma = wheelRGB(c.gamma);
  const gain = wheelRGB(c.gain);
  const cm = curveFn(c.curves.m);
  const cc = [curveFn(c.curves.r), curveFn(c.curves.g), curveFn(c.curves.b)];
  const tempOff = [c.temperature * 0.1 + c.tint * 0.03, -c.tint * 0.06, -c.temperature * 0.1 + c.tint * 0.03];
  for (let ch = 0; ch < 3; ch++) {
    for (let i = 0; i < 256; i++) {
      let v = i / 255;
      v += c.shadows * 0.3 * (1 - v) * (1 - v) * (1 - v);
      v += c.highlights * 0.3 * v * v * v;
      v += c.blacks * 0.15 * Math.pow(1 - v, 6);
      v += c.whites * 0.15 * Math.pow(v, 6);
      v = clamp(v, 0, 1);
      const g = 1 + gain[ch] * 0.5;
      const l = lift[ch] * 0.25;
      v = clamp(v * g + l * (1 - v), 0, 1);
      v = Math.pow(v, Math.pow(2, -gamma[ch] * 0.6));
      v = clamp(v + tempOff[ch], 0, 1);
      v = cc[ch](cm(v));
      luts[ch][i] = Math.round(v * 255);
    }
  }
  return luts;
}

export function applyGradeLut(img: ImageData, c: ColorParams) {
  const [lr, lg, lb] = buildLuts(c);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = lr[d[i]];
    d[i + 1] = lg[d[i + 1]];
    d[i + 2] = lb[d[i + 2]];
  }
}

export function applyLut3D(img: ImageData, lut: Lut, amount: number) {
  const n = lut.size;
  const L = lut.data;
  const d = img.data;
  const m = n - 1;
  const at = (r: number, g: number, b: number, ch: number) => L[((b * n + g) * n + r) * 3 + ch];
  for (let i = 0; i < d.length; i += 4) {
    const r = (d[i] / 255) * m;
    const g = (d[i + 1] / 255) * m;
    const b = (d[i + 2] / 255) * m;
    const r0 = Math.floor(r);
    const g0 = Math.floor(g);
    const b0 = Math.floor(b);
    const r1 = Math.min(m, r0 + 1);
    const g1 = Math.min(m, g0 + 1);
    const b1 = Math.min(m, b0 + 1);
    const fr = r - r0;
    const fg = g - g0;
    const fb = b - b0;
    for (let ch = 0; ch < 3; ch++) {
      const c00 = at(r0, g0, b0, ch) * (1 - fr) + at(r1, g0, b0, ch) * fr;
      const c10 = at(r0, g1, b0, ch) * (1 - fr) + at(r1, g1, b0, ch) * fr;
      const c01 = at(r0, g0, b1, ch) * (1 - fr) + at(r1, g0, b1, ch) * fr;
      const c11 = at(r0, g1, b1, ch) * (1 - fr) + at(r1, g1, b1, ch) * fr;
      const c0 = c00 * (1 - fg) + c10 * fg;
      const c1 = c01 * (1 - fg) + c11 * fg;
      const out = (c0 * (1 - fb) + c1 * fb) * 255;
      d[i + ch] = d[i + ch] * (1 - amount) + out * amount;
    }
  }
}

export function parseCube(text: string, name: string): Lut {
  let size = 0;
  const data: number[] = [];
  let dmin = [0, 0, 0];
  let dmax = [1, 1, 1];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("LUT_3D_SIZE")) size = parseInt(line.split(/\s+/)[1], 10);
    else if (line.startsWith("DOMAIN_MIN")) dmin = line.split(/\s+/).slice(1).map(Number);
    else if (line.startsWith("DOMAIN_MAX")) dmax = line.split(/\s+/).slice(1).map(Number);
    else if (/^[-+\d.]/.test(line)) {
      const v = line.split(/\s+/).map(Number);
      if (v.length >= 3) data.push(...v.slice(0, 3).map((x, i) => (x - dmin[i]) / (dmax[i] - dmin[i])));
    }
  }
  if (!size) throw new Error("Arquivo .cube inválido: LUT_3D_SIZE não encontrado (apenas LUTs 3D são suportadas).");
  if (data.length !== size * size * size * 3) throw new Error("Arquivo .cube inválido: quantidade de entradas incorreta.");
  return { name, size, data };
}

export function applyChroma(img: ImageData, ck: ChromaParams) {
  const [kr, kg, kb] = hexToRgb(ck.color);
  // Work in YCbCr chroma space for better key separation.
  const cb0 = -0.168736 * kr - 0.331264 * kg + 0.5 * kb;
  const cr0 = 0.5 * kr - 0.418688 * kg - 0.081312 * kb;
  const d = img.data;
  const sim = ck.similarity * 180;
  const sm = Math.max(1, ck.smooth * 180);
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const cb = -0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 0.5 * r - 0.418688 * g - 0.081312 * b;
    const dist = Math.hypot(cb - cb0, cr - cr0);
    if (dist < sim) {
      d[i + 3] = 0;
    } else if (dist < sim + sm) {
      const a = (dist - sim) / sm;
      d[i + 3] = d[i + 3] * a;
      // spill suppression
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      const s = ck.spill * (1 - a);
      d[i] = r + (gray - r) * s;
      d[i + 1] = g + (gray - g) * s;
      d[i + 2] = b + (gray - b) * s;
    } else if (ck.spill > 0 && dist < sim + sm * 3) {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      const s = ck.spill * 0.4 * (1 - (dist - sim - sm) / (sm * 2));
      d[i] = r + (gray - r) * s;
      d[i + 1] = g + (gray - g) * s;
      d[i + 2] = b + (gray - b) * s;
    }
  }
}

export interface AutoColor {
  brightness: number;
  contrast: number;
  saturation: number;
  temperature: number;
}

/** Analyses a frame and returns corrective values (levels stretch + white balance). */
export function analyseFrame(img: ImageData): AutoColor {
  const d = img.data;
  const hist = new Uint32Array(256);
  let n = 0;
  let sr = 0;
  let sb = 0;
  let sat = 0;
  for (let i = 0; i < d.length; i += 16) {
    if (d[i + 3] < 128) continue;
    const l = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    hist[l]++;
    n++;
    sr += d[i];
    sb += d[i + 2];
    sat += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
  }
  if (!n) return { brightness: 0, contrast: 0, saturation: 0, temperature: 0 };
  const pct = (p: number) => {
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= n * p) return i / 255;
    }
    return 1;
  };
  const lo = pct(0.01);
  const hi = pct(0.99);
  const mid = pct(0.5);
  const range = Math.max(0.1, hi - lo);
  return {
    contrast: clamp((0.92 - range) * 0.9, -0.2, 0.5),
    brightness: clamp((0.48 - mid) * 0.9, -0.4, 0.4),
    saturation: clamp(0.35 - sat / n / 255, -0.1, 0.35),
    temperature: clamp(((sb - sr) / n / 255) * 1.5, -0.4, 0.4),
  };
}
